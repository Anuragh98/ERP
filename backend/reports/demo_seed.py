"""
Idempotent 30-day realistic retail sales demo generator for analytics, GST reports, and Past Bills.
Uses billing.gst_engine so all CGST/SGST/apparel-slab calculations match production checkout.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta
from decimal import Decimal
import random

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone

from billing.gst_engine import calculate_bill_totals, calculate_line_gst
from billing.models import Invoice, InvoiceItem, Payment
from billing.views import _next_invoice_number
from catalog.models import ProductVariant


DEMO_PREFIX = "DEMO-M1-"

CUSTOMER_NAMES = [
    "Walk-in Customer",
    "Ananya Sharma",
    "Karthik Nair",
    "Priya Menon",
    "Vikramaditya Rao",
    "Sneha Kulkarni",
    "Arjun Reddy",
    "Meera Iyer",
    "Rohan Deshmukh",
    "Divya Krishnan",
    "Suresh Babu",
    "Nandini Joshi",
]

CUSTOMER_PHONES = [
    "",
    "9845011223",
    "9900123456",
    "9741098765",
    "9880445566",
    "9611223344",
    "9844112299",
    "9739001122",
]


def seed_monthly_demo_data(days: int = 30, reset: bool = False) -> dict[str, int]:
    """
    Generate realistic multi-department sales across the past `days` days (including today).
    Idempotent via `client_offline_id` prefixed with `DEMO-M1-`.
    """
    days = max(1, min(int(days), 90))

    if reset:
        demo_qs = Invoice.objects.filter(client_offline_id__startswith=DEMO_PREFIX)
        deleted_count = demo_qs.count()
        demo_qs.delete()
    else:
        deleted_count = 0

    if not ProductVariant.objects.exists():
        call_command("seed_pos")

    variants = list(ProductVariant.objects.select_related("product", "product__department"))
    if not variants:
        return {
            "created_count": 0,
            "skipped_count": 0,
            "deleted_count": deleted_count,
            "total_demo_invoices": 0,
        }

    # Ensure adequate stock so demo sales leave positive retail stock on shelf
    for v in variants:
        min_stock = Decimal("500.000") if v.unit_type == "KG" else Decimal("120.000")
        if v.stock_qty < min_stock:
            v.stock_qty = min_stock + Decimal("100.000")
            v.save(update_fields=["stock_qty"])

    User = get_user_model()
    cashier = User.objects.filter(username="cashier1").first() or User.objects.first()

    existing_demo_ids = set(
        Invoice.objects.filter(client_offline_id__startswith=DEMO_PREFIX).values_list(
            "client_offline_id", flat=True
        )
    )

    rng = random.Random(20261203)
    tz = timezone.get_current_timezone()
    today = timezone.localdate()

    created_count = 0
    skipped_count = 0

    with transaction.atomic():
        for day_offset in range(days - 1, -1, -1):
            bill_date = today - timedelta(days=day_offset)
            is_weekend = bill_date.weekday() >= 5
            bills_today = rng.randint(5, 8) if is_weekend else rng.randint(3, 5)

            for bill_idx in range(1, bills_today + 1):
                demo_id = f"{DEMO_PREFIX}{bill_date.strftime('%Y%m%d')}-{bill_idx:02d}"
                if demo_id in existing_demo_ids:
                    skipped_count += 1
                    continue

                hour = rng.choices(
                    [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
                    weights=[4, 7, 10, 8, 6, 6, 8, 12, 16, 18, 14, 7],
                    k=1,
                )[0]
                minute = rng.randint(2, 57)
                bill_dt = timezone.make_aware(
                    datetime.combine(bill_date, time(hour=hour, minute=minute)),
                    tz,
                )
                # Clamp today's demo timestamps so they don't appear in the future
                now_dt = timezone.now()
                if day_offset == 0 and bill_dt > now_dt:
                    bill_dt = now_dt - timedelta(minutes=rng.randint(5, 180))

                line_count = rng.randint(1, min(4, len(variants)))
                picked_variants = rng.sample(variants, line_count)

                line_breakdowns = []
                for variant in picked_variants:
                    if variant.unit_type == "KG":
                        qty = Decimal(str(rng.choice([0.5, 1.0, 1.5, 2.0, 2.5, 5.0]))).quantize(
                            Decimal("0.001")
                        )
                    elif variant.unit_type == "MTR":
                        qty = Decimal(str(rng.choice([1.5, 2.0, 2.5, 3.0, 4.0]))).quantize(
                            Decimal("0.001")
                        )
                    else:
                        qty = Decimal(str(rng.choice([1, 1, 1, 2, 2, 3]))).quantize(
                            Decimal("0.001")
                        )
                    disc_pct = Decimal(str(rng.choices([0, 0, 0, 5, 10], weights=[65, 10, 10, 10, 5], k=1)[0]))
                    line_breakdowns.append(
                        calculate_line_gst(
                            variant=variant,
                            quantity=qty,
                            unit_price=variant.selling_price,
                            discount_percent=disc_pct,
                            is_interstate=False,
                        )
                    )

                bill_disc = Decimal(str(rng.choices([0, 0, 0, 25, 50, 100], weights=[70, 5, 5, 10, 6, 4], k=1)[0]))
                totals = calculate_bill_totals(line_breakdowns, bill_disc)
                invoice_number = _next_invoice_number()

                cust_idx = rng.randrange(len(CUSTOMER_NAMES))
                cust_name = CUSTOMER_NAMES[cust_idx]
                cust_phone = (
                    ""
                    if cust_name == "Walk-in Customer"
                    else rng.choice(CUSTOMER_PHONES[1:])
                )

                invoice = Invoice.objects.create(
                    invoice_number=invoice_number,
                    counter_id=rng.choice(["CTR-01", "CTR-01", "CTR-02"]),
                    cashier=cashier,
                    customer_name=cust_name,
                    customer_phone=cust_phone,
                    subtotal=totals.subtotal,
                    total_cgst=totals.total_cgst,
                    total_sgst=totals.total_sgst,
                    total_igst=totals.total_igst,
                    discount_amount=totals.discount_amount,
                    round_off=totals.round_off,
                    grand_total=totals.grand_total,
                    status=Invoice.STATUS_PAID,
                    is_interstate=False,
                    client_offline_id=demo_id,
                )
                # auto_now_add ignores initial value, so update historical timestamp explicitly
                Invoice.objects.filter(pk=invoice.pk).update(created_at=bill_dt)

                InvoiceItem.objects.bulk_create(
                    [
                        InvoiceItem(
                            invoice=invoice,
                            variant=ln.variant,
                            quantity=ln.quantity,
                            unit_price=ln.unit_price,
                            discount_percent=ln.discount_percent,
                            taxable_value=ln.taxable_value,
                            cgst_rate=ln.cgst_rate,
                            cgst_amount=ln.cgst_amount,
                            sgst_rate=ln.sgst_rate,
                            sgst_amount=ln.sgst_amount,
                            igst_rate=ln.igst_rate,
                            igst_amount=ln.igst_amount,
                            line_total=ln.line_total,
                        )
                        for ln in line_breakdowns
                    ]
                )

                mode = rng.choices(
                    [Payment.MODE_UPI, Payment.MODE_CASH, Payment.MODE_CARD],
                    weights=[48, 34, 18],
                    k=1,
                )[0]
                if mode == Payment.MODE_UPI and totals.grand_total >= Decimal("500.00") and rng.random() < 0.2:
                    cash_part = Decimal("200.00")
                    upi_part = totals.grand_total - cash_part
                    Payment.objects.bulk_create(
                        [
                            Payment(invoice=invoice, mode=Payment.MODE_CASH, amount=cash_part),
                            Payment(
                                invoice=invoice,
                                mode=Payment.MODE_UPI,
                                amount=upi_part,
                                reference_number=f"UPI{rng.randint(100000, 999999)}",
                            ),
                        ]
                    )
                else:
                    ref = (
                        f"UPI{rng.randint(100000, 999999)}"
                        if mode == Payment.MODE_UPI
                        else (f"AUTH{rng.randint(1000, 9999)}" if mode == Payment.MODE_CARD else "")
                    )
                    Payment.objects.create(
                        invoice=invoice,
                        mode=mode,
                        amount=totals.grand_total,
                        reference_number=ref,
                    )

                created_count += 1

    total_demo = Invoice.objects.filter(client_offline_id__startswith=DEMO_PREFIX).count()
    return {
        "created_count": created_count,
        "skipped_count": skipped_count,
        "deleted_count": deleted_count,
        "total_demo_invoices": total_demo,
    }
