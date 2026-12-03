from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal
import uuid

from django.db import IntegrityError, transaction
from django.db.models import Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from catalog.models import ProductVariant
from inventory.models import StockLedger
from inventory.services import InsufficientStockError, apply_bulk_stock_movements

from .gst_engine import calculate_bill_totals, calculate_line_gst, round_2
from .models import CreditNote, Invoice, InvoiceItem, Payment
from .printer_escpos import print_invoice_escpos
from .serializers import CreditNoteSerializer, InvoiceSerializer


def _current_fy_prefix() -> str:
    today = timezone.localdate()
    if today.month >= 4:
        start_yy = today.year % 100
        end_yy = (today.year + 1) % 100
    else:
        start_yy = (today.year - 1) % 100
        end_yy = today.year % 100
    return f"INV/{start_yy:02d}-{end_yy:02d}/"


def _next_invoice_number() -> str:
    """
    Generate sequential FY invoice number (e.g., INV/26-27/00001).
    Must be called inside an active @transaction.atomic block.
    """
    prefix = _current_fy_prefix()
    last_inv = (
        Invoice.objects.select_for_update()
        .filter(invoice_number__startswith=prefix)
        .order_by("-invoice_number")
        .first()
    )
    if not last_inv:
        next_seq = 1
    else:
        try:
            next_seq = int(last_inv.invoice_number.split("/")[-1]) + 1
        except ValueError:
            next_seq = Invoice.objects.filter(invoice_number__startswith=prefix).count() + 1
    return f"{prefix}{next_seq:05d}"


def _build_lines_from_payload(raw_items, locked_variants, is_interstate: bool):
    line_breakdowns = []
    for entry in raw_items:
        vid = int(entry["variant_id"])
        qty = Decimal(str(entry["quantity"]))
        if qty <= Decimal("0"):
            raise ValueError("Item quantity must be greater than 0.")
        variant = locked_variants[vid]
        unit_price = (
            Decimal(str(entry["unit_price"]))
            if entry.get("unit_price") is not None
            else variant.selling_price
        )
        disc_pct = Decimal(str(entry.get("discount_percent") or "0"))
        line_breakdowns.append(
            calculate_line_gst(
                variant=variant,
                quantity=qty,
                unit_price=unit_price,
                discount_percent=disc_pct,
                is_interstate=is_interstate,
            )
        )
    return line_breakdowns


@api_view(["POST"])
def checkout(request):
    """
    Finalize a POS bill inside @transaction.atomic with select_for_update() stock locking.
    Supports split payments, CreditNote redemption, held bill conversion, and offline idempotency.
    """
    data = request.data
    raw_items = data.get("items") or []
    raw_payments = data.get("payments") or []
    if not raw_items:
        return Response(
            {"detail": "Cart items cannot be empty."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not raw_payments:
        return Response(
            {"detail": "At least one payment entry is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    client_offline_id = (data.get("client_offline_id") or "").strip() or None
    if client_offline_id:
        existing = (
            _invoice_queryset().filter(client_offline_id=client_offline_id).first()
        )
        if existing:
            return Response(InvoiceSerializer(existing).data, status=status.HTTP_200_OK)

    is_interstate = bool(data.get("is_interstate", False))
    bill_discount = Decimal(str(data.get("bill_discount_amount") or "0"))
    counter_id = (data.get("counter_id") or "CTR-01").strip()
    customer_name = (data.get("customer_name") or "Walk-in Customer").strip()
    customer_phone = (data.get("customer_phone") or "").strip()
    held_invoice_id = data.get("held_invoice_id")

    try:
        with transaction.atomic():
            invoice_number = _next_invoice_number()
            movements = [
                (int(item["variant_id"]), -Decimal(str(item["quantity"])))
                for item in raw_items
            ]
            locked_variants = apply_bulk_stock_movements(
                movements=movements,
                reason=StockLedger.REASON_SALE,
                reference_id=invoice_number,
                allow_negative=False,
            )

            line_breakdowns = _build_lines_from_payload(
                raw_items, locked_variants, is_interstate
            )
            totals = calculate_bill_totals(line_breakdowns, bill_discount)

            total_paid = sum(
                (Decimal(str(p["amount"])) for p in raw_payments), Decimal("0.00")
            )
            if total_paid < totals.grand_total:
                raise ValueError(
                    f"Paid amount Rs.{total_paid:.2f} is less than Grand Total Rs.{totals.grand_total:.2f}."
                )

            cashier = request.user if getattr(request.user, "is_authenticated", False) else None
            if held_invoice_id:
                invoice = Invoice.objects.select_for_update().get(
                    pk=held_invoice_id, status=Invoice.STATUS_HELD
                )
                invoice.items.all().delete()
                invoice.payments.all().delete()
                invoice.invoice_number = invoice_number
                invoice.counter_id = counter_id
                invoice.cashier = cashier
                invoice.customer_name = customer_name
                invoice.customer_phone = customer_phone
                invoice.subtotal = totals.subtotal
                invoice.total_cgst = totals.total_cgst
                invoice.total_sgst = totals.total_sgst
                invoice.total_igst = totals.total_igst
                invoice.discount_amount = totals.discount_amount
                invoice.round_off = totals.round_off
                invoice.grand_total = totals.grand_total
                invoice.status = Invoice.STATUS_PAID
                invoice.is_interstate = is_interstate
                invoice.client_offline_id = client_offline_id
                invoice.save()
            else:
                invoice = Invoice.objects.create(
                    invoice_number=invoice_number,
                    counter_id=counter_id,
                    cashier=cashier,
                    customer_name=customer_name,
                    customer_phone=customer_phone,
                    subtotal=totals.subtotal,
                    total_cgst=totals.total_cgst,
                    total_sgst=totals.total_sgst,
                    total_igst=totals.total_igst,
                    discount_amount=totals.discount_amount,
                    round_off=totals.round_off,
                    grand_total=totals.grand_total,
                    status=Invoice.STATUS_PAID,
                    is_interstate=is_interstate,
                    client_offline_id=client_offline_id,
                )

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

            change_due = round_2(total_paid - totals.grand_total)
            remaining_change = change_due
            payment_rows = []
            for p in raw_payments:
                mode = p["mode"]
                amt = round_2(Decimal(str(p["amount"])))
                if amt <= Decimal("0"):
                    raise ValueError("Payment amount must be positive.")
                ref = (p.get("reference_number") or "").strip()

                if mode == Payment.MODE_CREDIT_NOTE:
                    if not ref:
                        raise ValueError("Credit note barcode/code is required.")
                    cn = (
                        CreditNote.objects.select_for_update()
                        .filter(code=ref)
                        .first()
                    )
                    if not cn:
                        raise ValueError(f"Credit note '{ref}' not found.")
                    if cn.is_redeemed:
                        raise ValueError(f"Credit note '{ref}' is already redeemed.")
                    if cn.expires_at < timezone.now():
                        raise ValueError(f"Credit note '{ref}' has expired.")
                    if amt > cn.amount:
                        raise ValueError(
                            f"Credit note '{ref}' value Rs.{cn.amount:.2f} is less than requested Rs.{amt:.2f}."
                        )
                    cn.is_redeemed = True
                    cn.save(update_fields=["is_redeemed"])

                applied_amt = amt
                if mode == Payment.MODE_CASH and remaining_change > Decimal("0"):
                    deduct = min(amt, remaining_change)
                    applied_amt = round_2(amt - deduct)
                    remaining_change = round_2(remaining_change - deduct)

                if applied_amt > Decimal("0"):
                    payment_rows.append(
                        Payment(
                            invoice=invoice,
                            mode=mode,
                            amount=applied_amt,
                            reference_number=ref,
                        )
                    )

            Payment.objects.bulk_create(payment_rows)

    except IntegrityError:
        if client_offline_id:
            existing = (
                _invoice_queryset().filter(client_offline_id=client_offline_id).first()
            )
            if existing:
                return Response(
                    InvoiceSerializer(existing).data, status=status.HTTP_200_OK
                )
        return Response(
            {"detail": "Database integrity error during checkout. Please retry."},
            status=status.HTTP_409_CONFLICT,
        )
    except InsufficientStockError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
    except (ValueError, KeyError, ProductVariant.DoesNotExist, Invoice.DoesNotExist) as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    payload = InvoiceSerializer(invoice).data
    payload["change_due"] = float(change_due)
    return Response(payload, status=status.HTTP_201_CREATED)


@api_view(["POST"])
def hold_bill(request):
    """Park/hold the current cart without deducting stock (F6)."""
    data = request.data
    raw_items = data.get("items") or []
    if not raw_items:
        return Response(
            {"detail": "Cannot hold an empty cart."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    is_interstate = bool(data.get("is_interstate", False))
    bill_discount = Decimal(str(data.get("bill_discount_amount") or "0"))

    try:
        with transaction.atomic():
            variant_ids = [int(i["variant_id"]) for i in raw_items]
            variants = {
                v.id: v
                for v in ProductVariant.objects.select_related("product").filter(
                    id__in=variant_ids
                )
            }
            line_breakdowns = _build_lines_from_payload(
                raw_items, variants, is_interstate
            )
            totals = calculate_bill_totals(line_breakdowns, bill_discount)
            held_num = f"HELD-{timezone.localtime().strftime('%H%M%S')}-{uuid.uuid4().hex[:4].upper()}"
            cashier = request.user if getattr(request.user, "is_authenticated", False) else None
            invoice = Invoice.objects.create(
                invoice_number=held_num,
                counter_id=(data.get("counter_id") or "CTR-01").strip(),
                cashier=cashier,
                customer_name=(data.get("customer_name") or "Held Customer").strip(),
                customer_phone=(data.get("customer_phone") or "").strip(),
                subtotal=totals.subtotal,
                total_cgst=totals.total_cgst,
                total_sgst=totals.total_sgst,
                total_igst=totals.total_igst,
                discount_amount=totals.discount_amount,
                round_off=totals.round_off,
                grand_total=totals.grand_total,
                status=Invoice.STATUS_HELD,
                is_interstate=is_interstate,
            )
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
    except (ValueError, KeyError) as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response(InvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)


def _invoice_queryset():
    """Base Invoice queryset with cashier joined and nested relations prefetched."""
    return Invoice.objects.select_related("cashier").prefetch_related(
        Prefetch(
            "items",
            queryset=InvoiceItem.objects.select_related("variant", "variant__product"),
        ),
        "payments",
        "issued_credit_notes",
    )


@api_view(["GET"])
def held_bills_list(request):
    """List parked/held bills for recall (F7)."""
    qs = _invoice_queryset().filter(status=Invoice.STATUS_HELD).order_by("-created_at")
    return Response(InvoiceSerializer(qs, many=True).data)


@api_view(["DELETE"])
def held_bill_delete(request, pk: int):
    invoice = get_object_or_404(Invoice, pk=pk, status=Invoice.STATUS_HELD)
    invoice.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET"])
def invoice_list(request):
    qs = _invoice_queryset().order_by("-created_at")
    status_filter = request.query_params.get("status")
    if status_filter:
        qs = qs.filter(status=status_filter)
    else:
        qs = qs.exclude(status=Invoice.STATUS_HELD)

    q = (request.query_params.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(invoice_number__icontains=q)
            | Q(customer_name__icontains=q)
            | Q(customer_phone__icontains=q)
        )

    date_str = (request.query_params.get("date") or "").strip()
    if date_str:
        target_date = date.fromisoformat(date_str)
        tz = timezone.get_current_timezone()
        start_dt = timezone.make_aware(datetime.combine(target_date, time.min), tz)
        end_dt = start_dt + timedelta(days=1)
        qs = qs.filter(created_at__gte=start_dt, created_at__lt=end_dt)

    try:
        limit = int(request.query_params.get("limit", 50))
    except (TypeError, ValueError):
        limit = 50
    limit = max(1, min(limit, 100))

    return Response(InvoiceSerializer(qs[:limit], many=True).data)


@api_view(["GET"])
def invoice_lookup(request):
    """Lookup invoice by receipt barcode / invoice_number for Return/Exchange (F8)."""
    number = (request.query_params.get("number") or "").strip()
    if not number:
        return Response(
            {"detail": "Query parameter 'number' is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    qs = _invoice_queryset()
    invoice = qs.filter(invoice_number__iexact=number).first()
    if not invoice and number.isdigit():
        invoice = qs.filter(pk=int(number)).first()
    if not invoice:
        return Response(
            {"detail": f"Invoice '{number}' not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    return Response(InvoiceSerializer(invoice).data)


@api_view(["POST"])
def process_return(request, pk: int):
    """
    Process full or partial return on a PAID/PARTIAL_RETURN invoice,
    restore stock via StockLedger, and issue a CreditNote barcode.
    """
    return_items = request.data.get("items") or []
    if not return_items:
        return Response(
            {"detail": "Provide at least one item to return."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        with transaction.atomic():
            invoice = Invoice.objects.select_for_update().get(pk=pk)
            if invoice.status not in (
                Invoice.STATUS_PAID,
                Invoice.STATUS_PARTIAL_RETURN,
            ):
                raise ValueError(f"Invoice in status {invoice.status} cannot be returned.")

            inv_items = {
                item.id: item
                for item in InvoiceItem.objects.select_for_update()
                .select_related("variant")
                .filter(invoice=invoice)
            }

            stock_movements = []
            refund_total = Decimal("0.00")

            for req_item in return_items:
                item_id = int(req_item["invoice_item_id"])
                ret_qty = Decimal(str(req_item["return_qty"]))
                if ret_qty <= Decimal("0"):
                    raise ValueError("Return quantity must be positive.")
                if item_id not in inv_items:
                    raise ValueError(f"Invoice item {item_id} does not belong to invoice.")
                inv_item = inv_items[item_id]
                returnable = inv_item.quantity - inv_item.returned_qty
                if ret_qty > returnable:
                    raise ValueError(
                        f"Cannot return {ret_qty} of {inv_item.variant.sku}; only {returnable} remaining."
                    )

                pro_rata = round_2((inv_item.line_total / inv_item.quantity) * ret_qty)
                refund_total += pro_rata
                inv_item.returned_qty += ret_qty
                inv_item.save(update_fields=["returned_qty"])
                stock_movements.append((inv_item.variant_id, ret_qty))

            apply_bulk_stock_movements(
                movements=stock_movements,
                reason=StockLedger.REASON_RETURN,
                reference_id=invoice.invoice_number,
                allow_negative=True,
            )

            all_returned = all(
                it.returned_qty >= it.quantity for it in inv_items.values()
            )
            invoice.status = (
                Invoice.STATUS_RETURNED if all_returned else Invoice.STATUS_PARTIAL_RETURN
            )
            invoice.save(update_fields=["status"])

            cn_code = f"CN-{timezone.localdate().strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
            credit_note = CreditNote.objects.create(
                code=cn_code,
                original_invoice=invoice,
                amount=round_2(refund_total),
                expires_at=timezone.now() + timedelta(days=90),
            )
    except (ValueError, KeyError, Invoice.DoesNotExist) as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response(
        {
            "invoice": InvoiceSerializer(invoice).data,
            "credit_note": CreditNoteSerializer(credit_note).data,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET"])
def credit_note_list(request):
    """List active (unredeemed, non-expired) credit notes for Split-Payment dropdown."""
    qs = CreditNote.objects.select_related("original_invoice").filter(
        is_redeemed=False, expires_at__gte=timezone.now()
    )
    return Response(CreditNoteSerializer(qs[:100], many=True).data)


@api_view(["GET"])
def credit_note_lookup(request, code: str):
    cn = get_object_or_404(CreditNote, code=code.strip())
    return Response(CreditNoteSerializer(cn).data)


@api_view(["POST"])
def print_receipt(request, pk: int):
    invoice = get_object_or_404(Invoice, pk=pk)
    printer_type = request.data.get("printer_type")
    result = print_invoice_escpos(invoice, printer_type=printer_type)
    return Response(result)
