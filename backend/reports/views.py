from __future__ import annotations

from datetime import date
from decimal import Decimal

from django.db.models import F, Sum
from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.http import require_GET
from rest_framework.decorators import api_view
from rest_framework.response import Response

from billing.models import Invoice, InvoiceItem, Payment

from .exporters import export_gst_xlsx, export_invoices_csv


def _parse_date_range(date_str: str | None):
    if date_str:
        target_date = date.fromisoformat(date_str)
    else:
        target_date = timezone.localdate()
    return target_date


def build_daily_summary(target_date: date) -> tuple[list[Invoice], dict]:
    invoices = list(
        Invoice.objects.filter(created_at__date=target_date)
        .exclude(status=Invoice.STATUS_HELD)
        .order_by("-created_at")
    )
    inv_ids = [inv.id for inv in invoices]

    totals = Invoice.objects.filter(id__in=inv_ids).aggregate(
        subtotal=Sum("subtotal"),
        total_cgst=Sum("total_cgst"),
        total_sgst=Sum("total_sgst"),
        total_igst=Sum("total_igst"),
        discount_amount=Sum("discount_amount"),
        grand_total=Sum("grand_total"),
    )

    payments_qs = (
        Payment.objects.filter(invoice_id__in=inv_ids)
        .values("mode")
        .annotate(total=Sum("amount"))
        .order_by("mode")
    )

    dept_qs = (
        InvoiceItem.objects.filter(invoice_id__in=inv_ids)
        .values(
            department_code=F("variant__product__department__code"),
            department_name=F("variant__product__department__name"),
        )
        .annotate(total_qty=Sum("quantity"), sales_total=Sum("line_total"))
        .order_by("-sales_total")
    )

    hsn_qs = (
        InvoiceItem.objects.filter(invoice_id__in=inv_ids)
        .values(
            hsn_code=F("variant__product__hsn_code"),
            gst_rate=F("cgst_rate") + F("sgst_rate") + F("igst_rate"),
        )
        .annotate(
            total_qty=Sum("quantity"),
            taxable_value=Sum("taxable_value"),
            cgst_amount=Sum("cgst_amount"),
            sgst_amount=Sum("sgst_amount"),
            igst_amount=Sum("igst_amount"),
            line_total=Sum("line_total"),
        )
        .order_by("hsn_code")
    )

    def _f(val):
        return float(val or Decimal("0.00"))

    summary = {
        "date": target_date.isoformat(),
        "invoice_count": len(invoices),
        "subtotal": _f(totals["subtotal"]),
        "total_cgst": _f(totals["total_cgst"]),
        "total_sgst": _f(totals["total_sgst"]),
        "total_igst": _f(totals["total_igst"]),
        "discount_amount": _f(totals["discount_amount"]),
        "grand_total": _f(totals["grand_total"]),
        "payment_breakdown": [
            {"mode": row["mode"], "total": _f(row["total"])} for row in payments_qs
        ],
        "department_breakdown": [
            {
                "department_code": row["department_code"],
                "department_name": row["department_name"],
                "total_qty": _f(row["total_qty"]),
                "sales_total": _f(row["sales_total"]),
            }
            for row in dept_qs
        ],
        "hsn_summary": [
            {
                "hsn_code": row["hsn_code"],
                "gst_rate": _f(row["gst_rate"]),
                "total_qty": _f(row["total_qty"]),
                "taxable_value": _f(row["taxable_value"]),
                "cgst_amount": _f(row["cgst_amount"]),
                "sgst_amount": _f(row["sgst_amount"]),
                "igst_amount": _f(row["igst_amount"]),
                "line_total": _f(row["line_total"]),
            }
            for row in hsn_qs
        ],
    }
    return invoices, summary


@api_view(["GET"])
def daily_sales_summary(request):
    target_date = _parse_date_range(request.query_params.get("date"))
    _, summary = build_daily_summary(target_date)
    return Response(summary)


@require_GET
def export_sales_report(request):
    target_date = _parse_date_range(request.GET.get("date"))
    fmt = (request.GET.get("format") or "csv").lower()
    invoices, summary = build_daily_summary(target_date)

    if fmt == "xlsx":
        content = export_gst_xlsx(invoices, summary)
        resp = HttpResponse(
            content,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = (
            f'attachment; filename="pos_gst_report_{target_date.isoformat()}.xlsx"'
        )
        return resp

    content = export_invoices_csv(invoices)
    resp = HttpResponse(content, content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = (
        f'attachment; filename="pos_sales_report_{target_date.isoformat()}.csv"'
    )
    return resp
