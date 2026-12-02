"""
Indian GST Calculation Engine with Apparel Slab & Tax-Inclusive/Exclusive support.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable

from catalog.models import ProductVariant

TWO_PLACES = Decimal("0.01")
HUNDRED = Decimal("100")
APPAREL_THRESHOLD = Decimal("1000.00")


def round_2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def round_nearest_rupee(val: Decimal) -> Decimal:
    return val.quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def resolve_effective_gst_rate(
    variant: ProductVariant, effective_unit_price: Decimal
) -> Decimal:
    """
    Apparel Slab Logic:
    If product.is_apparel_slab is True:
      - unit price <= 1000 -> 5% GST (2.5% CGST + 2.5% SGST)
      - unit price > 1000  -> 12% GST (6% CGST + 6% SGST)
    Otherwise use variant.gst_rate.
    """
    if variant.product.is_apparel_slab:
        if effective_unit_price <= APPAREL_THRESHOLD:
            return Decimal("5.00")
        return Decimal("12.00")
    return Decimal(variant.gst_rate)


@dataclass
class LineTaxBreakdown:
    variant: ProductVariant
    quantity: Decimal
    unit_price: Decimal
    discount_percent: Decimal
    discount_amount: Decimal
    gst_rate: Decimal
    taxable_value: Decimal
    cgst_rate: Decimal
    cgst_amount: Decimal
    sgst_rate: Decimal
    sgst_amount: Decimal
    igst_rate: Decimal
    igst_amount: Decimal
    line_total: Decimal


def calculate_line_gst(
    variant: ProductVariant,
    quantity: Decimal,
    unit_price: Decimal | None = None,
    discount_percent: Decimal = Decimal("0.00"),
    is_interstate: bool = False,
) -> LineTaxBreakdown:
    """Calculate GST breakdown for a single invoice line."""
    qty = Decimal(quantity)
    price = Decimal(unit_price) if unit_price is not None else Decimal(variant.selling_price)
    disc_pct = Decimal(discount_percent or Decimal("0.00"))
    if disc_pct < Decimal("0") or disc_pct > Decimal("100"):
        raise ValueError("discount_percent must be between 0 and 100.")

    gross_total = round_2(price * qty)
    disc_factor = (HUNDRED - disc_pct) / HUNDRED
    effective_unit_price = price * disc_factor
    discounted_base = round_2(gross_total * disc_factor)
    item_discount_amount = round_2(gross_total - discounted_base)

    gst_rate = resolve_effective_gst_rate(variant, effective_unit_price)

    if variant.product.tax_inclusive:
        line_total = discounted_base
        divisor = Decimal("1") + (gst_rate / HUNDRED)
        taxable_value = round_2(line_total / divisor)
        tax_total = round_2(line_total - taxable_value)
    else:
        taxable_value = discounted_base
        tax_total = round_2(taxable_value * (gst_rate / HUNDRED))
        line_total = round_2(taxable_value + tax_total)

    if is_interstate:
        cgst_rate = Decimal("0.00")
        sgst_rate = Decimal("0.00")
        igst_rate = gst_rate
        cgst_amount = Decimal("0.00")
        sgst_amount = Decimal("0.00")
        igst_amount = tax_total
    else:
        half_rate = round_2(gst_rate / Decimal("2"))
        cgst_rate = half_rate
        sgst_rate = half_rate
        igst_rate = Decimal("0.00")
        cgst_amount = round_2(tax_total / Decimal("2"))
        sgst_amount = round_2(tax_total - cgst_amount)
        igst_amount = Decimal("0.00")

    return LineTaxBreakdown(
        variant=variant,
        quantity=qty,
        unit_price=price,
        discount_percent=disc_pct,
        discount_amount=item_discount_amount,
        gst_rate=gst_rate,
        taxable_value=taxable_value,
        cgst_rate=cgst_rate,
        cgst_amount=cgst_amount,
        sgst_rate=sgst_rate,
        sgst_amount=sgst_amount,
        igst_rate=igst_rate,
        igst_amount=igst_amount,
        line_total=line_total,
    )


@dataclass
class BillTotals:
    subtotal: Decimal
    total_cgst: Decimal
    total_sgst: Decimal
    total_igst: Decimal
    discount_amount: Decimal
    round_off: Decimal
    grand_total: Decimal


def calculate_bill_totals(
    lines: Iterable[LineTaxBreakdown],
    bill_discount_amount: Decimal = Decimal("0.00"),
) -> BillTotals:
    """
    Aggregate line breakdowns and apply any extra bill-level discount proportionally
    so taxable value and CGST/SGST/IGST stay GST-consistent, then compute round-off.
    """
    line_list = list(lines)
    raw_line_total_sum = sum((ln.line_total for ln in line_list), Decimal("0.00"))
    extra_disc = max(Decimal("0.00"), min(Decimal(bill_discount_amount), raw_line_total_sum))

    scale = Decimal("1")
    if raw_line_total_sum > Decimal("0.00") and extra_disc > Decimal("0.00"):
        scale = (raw_line_total_sum - extra_disc) / raw_line_total_sum

    subtotal = Decimal("0.00")
    total_cgst = Decimal("0.00")
    total_sgst = Decimal("0.00")
    total_igst = Decimal("0.00")
    item_discounts = Decimal("0.00")
    net_total_sum = Decimal("0.00")

    for ln in line_list:
        item_discounts += ln.discount_amount
        if scale != Decimal("1"):
            ln.line_total = round_2(ln.line_total * scale)
            ln.taxable_value = round_2(ln.taxable_value * scale)
            tax_total = round_2(ln.line_total - ln.taxable_value)
            if ln.igst_rate > Decimal("0.00"):
                ln.igst_amount = tax_total
                ln.cgst_amount = Decimal("0.00")
                ln.sgst_amount = Decimal("0.00")
            else:
                ln.cgst_amount = round_2(tax_total / Decimal("2"))
                ln.sgst_amount = round_2(tax_total - ln.cgst_amount)
        subtotal += ln.taxable_value
        total_cgst += ln.cgst_amount
        total_sgst += ln.sgst_amount
        total_igst += ln.igst_amount
        net_total_sum += ln.line_total

    grand_total = round_nearest_rupee(net_total_sum)
    round_off = round_2(grand_total - net_total_sum)

    return BillTotals(
        subtotal=round_2(subtotal),
        total_cgst=round_2(total_cgst),
        total_sgst=round_2(total_sgst),
        total_igst=round_2(total_igst),
        discount_amount=round_2(item_discounts + extra_disc),
        round_off=round_off,
        grand_total=round_2(grand_total),
    )
