from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from billing.gst_engine import calculate_line_gst
from billing.models import CreditNote, Invoice
from billing.printer_escpos import print_invoice_escpos
from catalog.models import Category, Department, Product, ProductVariant
from inventory.models import StockLedger


class BillingGSTAndCheckoutTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.dept = Department.objects.create(name="Garments", code="GARMENT")
        self.cat = Category.objects.create(department=self.dept, name="Shirts")
        self.shirt_prod = Product.objects.create(
            name="Cotton Shirt",
            department=self.dept,
            category=self.cat,
            hsn_code="6205",
            tax_inclusive=True,
            is_apparel_slab=True,
        )
        self.shirt_low = ProductVariant.objects.create(
            product=self.shirt_prod,
            sku="SHIRT-899",
            size="M",
            color="White",
            mrp=Decimal("999.00"),
            selling_price=Decimal("899.00"),
            gst_rate=Decimal("12.00"),  # Should be overridden to 5% by apparel slab!
            stock_qty=Decimal("10.000"),
        )
        self.shirt_high = ProductVariant.objects.create(
            product=self.shirt_prod,
            sku="SHIRT-1450",
            size="L",
            color="Blue",
            mrp=Decimal("1599.00"),
            selling_price=Decimal("1450.00"),
            gst_rate=Decimal("5.00"),  # Should be overridden to 12% by apparel slab!
            stock_qty=Decimal("5.000"),
        )

    def test_apparel_slab_and_tax_inclusive_formula(self):
        low_line = calculate_line_gst(self.shirt_low, Decimal("1"))
        self.assertEqual(low_line.gst_rate, Decimal("5.00"))
        self.assertEqual(low_line.cgst_rate, Decimal("2.50"))
        self.assertEqual(low_line.sgst_rate, Decimal("2.50"))
        self.assertEqual(low_line.taxable_value, Decimal("856.19"))
        self.assertEqual(low_line.cgst_amount + low_line.sgst_amount, Decimal("42.81"))

        high_line = calculate_line_gst(self.shirt_high, Decimal("1"))
        self.assertEqual(high_line.gst_rate, Decimal("12.00"))
        self.assertEqual(high_line.cgst_rate, Decimal("6.00"))
        self.assertEqual(high_line.taxable_value, Decimal("1294.64"))

    def test_checkout_hold_return_credit_note_and_reports(self):
        # 1. Hold bill (does not deduct stock)
        hold_resp = self.client.post(
            "/api/billing/hold/",
            {
                "counter_id": "CTR-01",
                "customer_name": "Ananya",
                "items": [{"variant_id": self.shirt_low.id, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(hold_resp.status_code, 201)
        held_id = hold_resp.data["id"]
        self.shirt_low.refresh_from_db()
        self.assertEqual(self.shirt_low.stock_qty, Decimal("10.000"))

        # 2. Convert held bill to PAID via split payment
        checkout_resp = self.client.post(
            "/api/billing/checkout/",
            {
                "held_invoice_id": held_id,
                "counter_id": "CTR-01",
                "customer_name": "Ananya",
                "items": [{"variant_id": self.shirt_low.id, "quantity": 2}],
                "payments": [
                    {"mode": "UPI", "amount": 1000, "reference_number": "UPI123"},
                    {"mode": "CASH", "amount": 800},
                ],
            },
            format="json",
        )
        self.assertEqual(checkout_resp.status_code, 201)
        inv_num = checkout_resp.data["invoice_number"]
        self.assertRegex(inv_num, r"^INV/\d{2}-\d{2}/00001$")
        self.assertEqual(Decimal(str(checkout_resp.data["grand_total"])), Decimal("1798.00"))

        self.shirt_low.refresh_from_db()
        self.assertEqual(self.shirt_low.stock_qty, Decimal("8.000"))
        self.assertEqual(StockLedger.objects.filter(reference_id=inv_num).count(), 1)

        # 3. ESC/POS print preview
        inv_obj = Invoice.objects.get(pk=checkout_resp.data["id"])
        print_res = print_invoice_escpos(inv_obj)
        self.assertIn(inv_num, print_res["text_preview"])
        self.assertGreater(print_res["escpos_byte_length"], 50)

        # 4. Partial return -> stock restored & CreditNote issued
        inv_item_id = checkout_resp.data["items"][0]["id"]
        ret_resp = self.client.post(
            f"/api/billing/invoices/{inv_obj.id}/return/",
            {"items": [{"invoice_item_id": inv_item_id, "return_qty": 1}]},
            format="json",
        )
        self.assertEqual(ret_resp.status_code, 201)
        self.assertEqual(ret_resp.data["invoice"]["status"], "PARTIAL_RETURN")
        cn_code = ret_resp.data["credit_note"]["code"]
        self.shirt_low.refresh_from_db()
        self.assertEqual(self.shirt_low.stock_qty, Decimal("9.000"))

        cn_list_resp = self.client.get("/api/billing/credit-notes/")
        self.assertEqual(cn_list_resp.status_code, 200)
        self.assertEqual(len(cn_list_resp.data), 1)
        self.assertEqual(cn_list_resp.data[0]["code"], cn_code)

        # 5. Redeem CreditNote in a new checkout
        redeem_resp = self.client.post(
            "/api/billing/checkout/",
            {
                "items": [{"variant_id": self.shirt_high.id, "quantity": 1}],
                "payments": [
                    {"mode": "CREDIT_NOTE", "amount": 899, "reference_number": cn_code},
                    {"mode": "CARD", "amount": 551, "reference_number": "VISA-4242"},
                ],
            },
            format="json",
        )
        self.assertEqual(redeem_resp.status_code, 201)
        self.assertTrue(CreditNote.objects.get(code=cn_code).is_redeemed)

        # 6. Reports daily summary & export
        rep_resp = self.client.get("/api/reports/daily-summary/")
        self.assertEqual(rep_resp.status_code, 200)
        self.assertEqual(rep_resp.data["invoice_count"], 2)

        csv_resp = self.client.get("/api/reports/export/?format=csv")
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn("INV/", csv_resp.content.decode("utf-8"))

        xlsx_resp = self.client.get("/api/reports/export/?format=xlsx")
        self.assertEqual(xlsx_resp.status_code, 200)
        self.assertTrue(xlsx_resp.content.startswith(b"PK"))

        # 7. Past invoices search & stock inward adjustment
        hist_resp = self.client.get("/api/billing/invoices/?q=Ananya")
        self.assertEqual(hist_resp.status_code, 200)
        self.assertEqual(len(hist_resp.data), 1)

        adj_resp = self.client.post(
            "/api/inventory/adjust/",
            {
                "variant_id": self.shirt_low.id,
                "delta_qty": 15,
                "reason": "PURCHASE",
                "reference_id": "GRN-001",
            },
            format="json",
        )
        self.assertEqual(adj_resp.status_code, 201)
        self.shirt_low.refresh_from_db()
        self.assertEqual(self.shirt_low.stock_qty, Decimal("24.000"))

    def test_insufficient_stock_blocked(self):
        resp = self.client.post(
            "/api/billing/checkout/",
            {
                "items": [{"variant_id": self.shirt_high.id, "quantity": 99}],
                "payments": [{"mode": "CASH", "amount": 200000}],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 409)
