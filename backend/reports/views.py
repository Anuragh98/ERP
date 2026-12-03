from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, F, Sum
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


def _local_day_bounds(target_date: date):
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.combine(target_date, time.min), tz)
    end_dt = start_dt + timedelta(days=1)
    return start_dt, end_dt


def build_daily_summary(target_date: date) -> tuple[list[Invoice], dict]:
    start_dt, end_dt = _local_day_bounds(target_date)
    invoices = list(
        Invoice.objects.filter(created_at__gte=start_dt, created_at__lt=end_dt)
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


@api_view(["GET"])
def sales_analytics(request):
    """
    Aggregated multi-day analytics for revenue trends, department profit, payment mix,
    peak store hours, and top-selling SKUs.
    Buckets dates/hours in Python via localtime() to avoid MySQL CONVERT_TZ null issues.
    """
    try:
        days = int(request.query_params.get("days", 30))
    except (TypeError, ValueError):
        days = 30
    days = max(1, min(days, 365))

    tz = timezone.get_current_timezone()
    end_date = timezone.localdate()
    start_date = end_date - timedelta(days=days - 1)
    start_dt = timezone.make_aware(datetime.combine(start_date, time.min), tz)
    end_dt = timezone.make_aware(datetime.combine(end_date + timedelta(days=1), time.min), tz)

    inv_rows = list(
        Invoice.objects.filter(created_at__gte=start_dt, created_at__lt=end_dt)
        .exclude(status=Invoice.STATUS_HELD)
        .values_list(
            "id",
            "created_at",
            "subtotal",
            "total_cgst",
            "total_sgst",
            "total_igst",
            "discount_amount",
            "grand_total",
        )
    )

    daily_map: dict[str, dict] = {}
    for offset in range(days):
        d = (start_date + timedelta(days=offset)).isoformat()
        daily_map[d] = {
            "date": d,
            "invoice_count": 0,
            "grand_total": 0.0,
            "taxable_value": 0.0,
            "total_gst": 0.0,
        }

    hourly_map: dict[int, dict] = {
        h: {"hour": h, "label": f"{h:02d}:00", "invoice_count": 0, "grand_total": 0.0}
        for h in range(24)
    }

    inv_ids: list[int] = []
    total_subtotal = Decimal("0.00")
    total_gst = Decimal("0.00")
    total_discount = Decimal("0.00")
    total_grand = Decimal("0.00")

    for inv_id, created_at, subtotal, cgst, sgst, igst, disc, grand in inv_rows:
        inv_ids.append(inv_id)
        local_dt = timezone.localtime(created_at, tz)
        day_key = local_dt.date().isoformat()
        hour_key = local_dt.hour
        gst_val = (cgst or Decimal("0.00")) + (sgst or Decimal("0.00")) + (igst or Decimal("0.00"))
        sub_val = subtotal or Decimal("0.00")
        grand_val = grand or Decimal("0.00")
        disc_val = disc or Decimal("0.00")

        total_subtotal += sub_val
        total_gst += gst_val
        total_discount += disc_val
        total_grand += grand_val

        if day_key in daily_map:
            daily_map[day_key]["invoice_count"] += 1
            daily_map[day_key]["grand_total"] += float(grand_val)
            daily_map[day_key]["taxable_value"] += float(sub_val)
            daily_map[day_key]["total_gst"] += float(gst_val)

        hourly_map[hour_key]["invoice_count"] += 1
        hourly_map[hour_key]["grand_total"] += float(grand_val)

    def _f(val) -> float:
        return round(float(val or Decimal("0.00")), 2)

    payment_rows = (
        Payment.objects.filter(invoice_id__in=inv_ids)
        .values("mode")
        .annotate(total=Sum("amount"), count=Count("id"))
        .order_by("-total")
        if inv_ids
        else []
    )

    dept_rows = (
        list(
            InvoiceItem.objects.filter(invoice_id__in=inv_ids)
            .values(
                department_code=F("variant__product__department__code"),
                department_name=F("variant__product__department__name"),
            )
            .annotate(
                total_qty=Sum("quantity"),
                taxable_value=Sum("taxable_value"),
                sales_total=Sum("line_total"),
                cost_total=Sum(F("quantity") * F("variant__cost_price")),
            )
            .order_by("-sales_total")
        )
        if inv_ids
        else []
    )

    top_product_rows = (
        list(
            InvoiceItem.objects.filter(invoice_id__in=inv_ids)
            .values(
                sku=F("variant__sku"),
                product_name=F("variant__product__name"),
                department_name=F("variant__product__department__name"),
                unit_type=F("variant__unit_type"),
            )
            .annotate(
                total_qty=Sum("quantity"),
                taxable_value=Sum("taxable_value"),
                revenue=Sum("line_total"),
                cost_total=Sum(F("quantity") * F("variant__cost_price")),
            )
            .order_by("-revenue")[:10]
        )
        if inv_ids
        else []
    )

    total_items_sold = sum((float(r["total_qty"] or 0) for r in dept_rows), 0.0)
    total_taxable_items = sum(
        (Decimal(str(r["taxable_value"] or "0.00")) for r in dept_rows), Decimal("0.00")
    )
    total_cost = sum(
        (Decimal(str(r["cost_total"] or "0.00")) for r in dept_rows), Decimal("0.00")
    )
    estimated_profit = total_taxable_items - total_cost
    profit_margin_pct = (
        round(float(estimated_profit / total_taxable_items * Decimal("100")), 1)
        if total_taxable_items > Decimal("0.00")
        else 0.0
    )
    invoice_count = len(inv_ids)
    avg_bill_value = (
        round(float(total_grand) / invoice_count, 2) if invoice_count > 0 else 0.0
    )

    # Return active store hours (09:00..22:00) plus any outside hour with sales
    hourly_breakdown = [
        {
            "hour": h,
            "label": row["label"],
            "invoice_count": row["invoice_count"],
            "grand_total": round(row["grand_total"], 2),
        }
        for h, row in hourly_map.items()
        if 9 <= h <= 22 or row["invoice_count"] > 0
    ]

    daily_series = [
        {
            "date": row["date"],
            "invoice_count": row["invoice_count"],
            "grand_total": round(row["grand_total"], 2),
            "taxable_value": round(row["taxable_value"], 2),
            "total_gst": round(row["total_gst"], 2),
        }
        for row in daily_map.values()
    ]

    return Response(
        {
            "range_days": days,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "summary": {
                "invoice_count": invoice_count,
                "grand_total": _f(total_grand),
                "subtotal": _f(total_subtotal),
                "total_gst": _f(total_gst),
                "discount_amount": _f(total_discount),
                "avg_bill_value": avg_bill_value,
                "estimated_profit": _f(estimated_profit),
                "profit_margin_pct": profit_margin_pct,
                "total_items_sold": round(total_items_sold, 2),
            },
            "daily_series": daily_series,
            "payment_breakdown": [
                {
                    "mode": row["mode"],
                    "count": row["count"],
                    "total": _f(row["total"]),
                }
                for row in payment_rows
            ],
            "department_breakdown": [
                {
                    "department_code": row["department_code"],
                    "department_name": row["department_name"],
                    "total_qty": round(float(row["total_qty"] or 0), 3),
                    "sales_total": _f(row["sales_total"]),
                    "taxable_value": _f(row["taxable_value"]),
                    "estimated_profit": _f(
                        Decimal(str(row["taxable_value"] or "0.00"))
                        - Decimal(str(row["cost_total"] or "0.00"))
                    ),
                }
                for row in dept_rows
            ],
            "top_products": [
                {
                    "sku": row["sku"],
                    "product_name": row["product_name"],
                    "department_name": row["department_name"],
                    "unit_type": row["unit_type"],
                    "total_qty": round(float(row["total_qty"] or 0), 3),
                    "revenue": _f(row["revenue"]),
                    "estimated_profit": _f(
                        Decimal(str(row["taxable_value"] or "0.00"))
                        - Decimal(str(row["cost_total"] or "0.00"))
                    ),
                }
                for row in top_product_rows
            ],
            "hourly_breakdown": hourly_breakdown,
        }
    )
