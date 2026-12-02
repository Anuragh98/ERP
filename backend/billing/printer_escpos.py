"""
80mm Thermal Receipt ESC/POS formatter & printer adapter using python-escpos.
Supports 'dummy' (in-memory/preview), 'network' (LAN thermal printer), or 'usb'.
"""
from __future__ import annotations

from django.conf import settings
from django.utils import timezone
from escpos.printer import Dummy, Network


def _build_printer(printer_type: str):
    cfg = settings.POS_STORE_CONFIG
    if printer_type == "network":
        return Network(cfg["printer_host"], port=cfg["printer_port"], timeout=5)
    return Dummy()


def format_80mm_text(invoice) -> str:
    """Build a crisp 48-column plain-text 80mm receipt representation."""
    cfg = settings.POS_STORE_CONFIG
    width = 48
    sep = "-" * width
    dsep = "=" * width
    lines = [
        cfg["store_name"].center(width),
        cfg["store_address"][:width].center(width),
        f"GSTIN: {cfg['gstin']} | Ph: {cfg['phone']}".center(width),
        dsep,
        f"Bill No : {invoice.invoice_number:<22} Ctr: {invoice.counter_id}",
        f"Date    : {timezone.localtime(invoice.created_at).strftime('%d-%b-%Y %I:%M %p')}",
        f"Customer: {invoice.customer_name[:25]} {invoice.customer_phone}".strip(),
        sep,
        f"{'ITEM / HSN':<20} {'QTY':>6} {'RATE':>9} {'AMT':>10}",
        sep,
    ]
    for item in invoice.items.select_related("variant", "variant__product").all():
        name = f"{item.variant.product.name[:22]} ({item.variant.product.hsn_code})"
        lines.append(name[:width])
        qty_str = f"{item.quantity:.3f}" if item.variant.unit_type != "PCS" else f"{int(item.quantity)}"
        lines.append(
            f"  {item.variant.sku[:16]:<18} {qty_str:>6} {item.unit_price:>9.2f} {item.line_total:>10.2f}"
        )
    lines.extend(
        [
            sep,
            f"{'Taxable Value (Subtotal)':<34} {invoice.subtotal:>13.2f}",
            f"{'CGST':<34} {invoice.total_cgst:>13.2f}",
            f"{'SGST':<34} {invoice.total_sgst:>13.2f}",
        ]
    )
    if invoice.total_igst > 0:
        lines.append(f"{'IGST':<34} {invoice.total_igst:>13.2f}")
    if invoice.discount_amount > 0:
        lines.append(f"{'Total Discount':<34} {-invoice.discount_amount:>13.2f}")
    if invoice.round_off != 0:
        lines.append(f"{'Round Off':<34} {invoice.round_off:>13.2f}")
    lines.extend(
        [
            dsep,
            f"{'GRAND TOTAL (INR)':<34} {invoice.grand_total:>13.2f}",
            dsep,
            "PAYMENTS:",
        ]
    )
    for pay in invoice.payments.all():
        ref = f" [{pay.reference_number}]" if pay.reference_number else ""
        lines.append(f"  {pay.mode:<14}{ref:<18} {pay.amount:>14.2f}")
    lines.extend(
        [
            sep,
            f"Receipt Barcode: {invoice.invoice_number}".center(width),
            "Thank you for shopping with us!".center(width),
            "Exchange within 7 days with original bill.".center(width),
        ]
    )
    return "\n".join(lines)


def print_invoice_escpos(invoice, printer_type: str | None = None) -> dict:
    """Emit ESC/POS commands for an 80mm thermal printer and return preview metadata."""
    mode = printer_type or settings.POS_STORE_CONFIG.get("printer_type", "dummy")
    printer = _build_printer(mode)
    cfg = settings.POS_STORE_CONFIG

    printer.set(align="center", bold=True, width=2, height=2)
    printer.text(f"{cfg['store_name']}\n")
    printer.set(align="center", bold=False, width=1, height=1)
    printer.text(f"{cfg['store_address']}\n")
    printer.text(f"GSTIN: {cfg['gstin']} | Ph: {cfg['phone']}\n")
    printer.text("=" * 48 + "\n")

    printer.set(align="left", bold=False)
    printer.text(f"Bill No : {invoice.invoice_number}   Ctr: {invoice.counter_id}\n")
    printer.text(
        f"Date    : {timezone.localtime(invoice.created_at).strftime('%d-%b-%Y %I:%M %p')}\n"
    )
    if invoice.customer_name or invoice.customer_phone:
        printer.text(f"Customer: {invoice.customer_name} {invoice.customer_phone}\n")
    printer.text("-" * 48 + "\n")
    printer.text(f"{'ITEM / HSN':<20} {'QTY':>6} {'RATE':>9} {'AMT':>10}\n")
    printer.text("-" * 48 + "\n")

    for item in invoice.items.select_related("variant", "variant__product").all():
        printer.text(f"{item.variant.product.name[:34]} ({item.variant.product.hsn_code})\n")
        qty_str = f"{item.quantity:.3f}" if item.variant.unit_type != "PCS" else f"{int(item.quantity)}"
        printer.text(
            f"  {item.variant.sku[:16]:<18} {qty_str:>6} {item.unit_price:>9.2f} {item.line_total:>10.2f}\n"
        )

    printer.text("-" * 48 + "\n")
    printer.text(f"{'Subtotal (Taxable)':<34} {invoice.subtotal:>13.2f}\n")
    printer.text(f"{'CGST':<34} {invoice.total_cgst:>13.2f}\n")
    printer.text(f"{'SGST':<34} {invoice.total_sgst:>13.2f}\n")
    if invoice.total_igst > 0:
        printer.text(f"{'IGST':<34} {invoice.total_igst:>13.2f}\n")
    if invoice.discount_amount > 0:
        printer.text(f"{'Discount':<34} {-invoice.discount_amount:>13.2f}\n")
    printer.text(f"{'Round Off':<34} {invoice.round_off:>13.2f}\n")

    printer.set(bold=True)
    printer.text("=" * 48 + "\n")
    printer.text(f"{'GRAND TOTAL (INR)':<34} {invoice.grand_total:>13.2f}\n")
    printer.text("=" * 48 + "\n")
    printer.set(bold=False)

    for pay in invoice.payments.all():
        printer.text(f"Paid ({pay.mode}): Rs.{pay.amount:.2f} {pay.reference_number}\n")

    printer.set(align="center")
    try:
        printer.barcode(invoice.invoice_number, "CODE128", height=64, width=2, pos="BELOW")
    except Exception:
        printer.text(f"\n[{invoice.invoice_number}]\n")

    printer.text("\nThank you for shopping with us!\n")
    printer.cut()

    raw_bytes = getattr(printer, "output", b"")
    if hasattr(printer, "close"):
        try:
            printer.close()
        except Exception:
            pass

    return {
        "printer_mode": mode,
        "escpos_byte_length": len(raw_bytes),
        "text_preview": format_80mm_text(invoice),
    }
