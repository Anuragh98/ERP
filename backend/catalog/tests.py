from decimal import Decimal

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from catalog.barcode_utils import (
    calculate_ean13_check_digit,
    generate_ean13_barcode,
    is_valid_ean13,
    render_barcode_png,
    render_barcode_svg,
)
from catalog.models import Category, Department, Product, ProductVariant


class CatalogBarcodeTests(TestCase):
    def setUp(self):
        self.dept = Department.objects.create(name="Groceries", code="GROCERY")
        self.cat = Category.objects.create(department=self.dept, name="Loose Staples")
        self.product = Product.objects.create(
            name="Sona Masoori Rice",
            department=self.dept,
            category=self.cat,
            hsn_code="1006",
            tax_inclusive=True,
            is_apparel_slab=False,
        )

    def test_auto_assign_valid_ean13_on_save(self):
        variant = ProductVariant.objects.create(
            product=self.product,
            sku="RICE-001",
            plu_code="10101",
            unit_type=ProductVariant.UNIT_KG,
            mrp=Decimal("72.00"),
            selling_price=Decimal("64.00"),
            gst_rate=Decimal("5.00"),
            stock_qty=Decimal("100.000"),
        )
        self.assertEqual(len(variant.barcode), 13)
        self.assertTrue(is_valid_ean13(variant.barcode))

    def test_render_svg_and_png_labels(self):
        code = generate_ean13_barcode(123456)
        svg = render_barcode_svg(code)
        png = render_barcode_png(code, title="Sona Masoori Rice", sku="RICE-001", mrp="72.00")
        self.assertIn(b"<svg", svg)
        self.assertTrue(png.startswith(b"\x89PNG"))

        variant = ProductVariant.objects.create(
            product=self.product,
            sku="RICE-LBL",
            mrp=Decimal("72.00"),
            selling_price=Decimal("64.00"),
            gst_rate=Decimal("5.00"),
            stock_qty=Decimal("10.000"),
        )
        client = APIClient()
        svg_resp = client.get(f"/api/catalog/variants/{variant.id}/label/?format=svg")
        self.assertEqual(svg_resp.status_code, 200)
        self.assertIn(b"<svg", svg_resp.content)
        png_resp = client.get(f"/api/catalog/variants/{variant.id}/label/?format=png")
        self.assertEqual(png_resp.status_code, 200)
        self.assertTrue(png_resp.content.startswith(b"\x89PNG"))

    def test_weighing_scale_ean13_lookup(self):
        ProductVariant.objects.create(
            product=self.product,
            sku="RICE-001",
            plu_code="10101",
            unit_type=ProductVariant.UNIT_KG,
            mrp=Decimal("72.00"),
            selling_price=Decimal("64.00"),
            gst_rate=Decimal("5.00"),
            stock_qty=Decimal("100.000"),
        )
        # Prefix 21 + PLU 10101 + 01250 grams (1.250 KG) + check digit
        base12 = "211010101250"
        scale_barcode = base12 + calculate_ean13_check_digit(base12)

        client = APIClient()
        resp = client.get(f"/api/catalog/lookup/?code={scale_barcode}")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data["is_weight_barcode"])
        self.assertAlmostEqual(resp.data["detected_weight_kg"], 1.25)
        self.assertEqual(resp.data["sku"], "RICE-001")

    def test_seed_pos_command(self):
        call_command("seed_pos")
        self.assertGreaterEqual(Department.objects.count(), 5)
        self.assertGreaterEqual(ProductVariant.objects.count(), 14)

    def test_quick_add_product_variant(self):
        client = APIClient()
        resp = client.post(
            "/api/catalog/quick-add/",
            {
                "department_id": self.dept.id,
                "category_name": "Dry Fruits",
                "product_name": "Kaju Cashews",
                "hsn_code": "0801",
                "sku": "GRO-KAJU-1KG",
                "unit_type": "KG",
                "mrp": 980,
                "selling_price": 890,
                "gst_rate": 12,
                "opening_stock": 25,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.data["sku"], "GRO-KAJU-1KG")
        self.assertTrue(is_valid_ean13(resp.data["barcode"]))
        self.assertEqual(Decimal(str(resp.data["stock_qty"])), Decimal("25.000"))

        patch_resp = client.patch(
            f"/api/catalog/variants/{resp.data['id']}/",
            {"mrp": 1050, "selling_price": 945, "cost_price": 760, "gst_rate": 12},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(Decimal(str(patch_resp.data["selling_price"])), Decimal("945.00"))
        self.assertEqual(Decimal(str(patch_resp.data["mrp"])), Decimal("1050.00"))
