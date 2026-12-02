"""
CSV and Excel (XLSX) GST & Sales report exporters.
"""
from __future__ import annotations

import csv
import io
from typing import Iterable

from openpyxl import Workbook
from openpyxl.styles import Font


def export_invoices_csv(invoices: Iterable) -> bytes:
    """Export invoice-level GST summary as UTF-8 CSV bytes."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Invoice Number",
            "Date",
            "Counter",
            "Customer",
            "Phone",
            "Status",
            "Subtotal",
            "CGST",
            "SGST",
            "IGST",
            "Discount",
            "Round Off",
            "Grand Total",
        ]
    )
    for inv in invoices:
        writer.writerow(
            [
                inv.invoice_number,
                inv.created_at.strftime("%Y-%m-%d %H:%M:%S"),
                inv.counter_id,
                inv.customer_name,
                inv.customer_phone,
                inv.status,
                f"{inv.subtotal:.2f}",
                f"{inv.total_cgst:.2f}",
                f"{inv.total_sgst:.2f}",
                f"{inv.total_igst:.2f}",
                f"{inv.discount_amount:.2f}",
                f"{inv.round_off:.2f}",
                f"{inv.grand_total:.2f}",
            ]
        )
    return buf.getvalue().encode("utf-8-sig")


def export_gst_xlsx(invoices: Iterable, summary: dict) -> bytes:
    """Export multi-sheet GST & Departmental Sales Excel workbook."""
    wb = Workbook()
    ws_inv = wb.active
    ws_inv.title = "Invoices"

    headers = [
        "Invoice Number",
        "Date",
        "Counter",
        "Customer",
        "Status",
        "Taxable Value",
        "CGST",
        "SGST",
        "IGST",
        "Discount",
        "Grand Total",
    ]
    ws_inv.append(headers)
    for cell in ws_inv[1]:
        cell.font = Font(bold=True)

    for inv in invoices:
        ws_inv.append(
            [
                inv.invoice_number,
                inv.created_at.strftime("%Y-%m-%d %H:%M"),
                inv.counter_id,
                inv.customer_name,
                inv.status,
                float(inv.subtotal),
                float(inv.total_cgst),
                float(inv.total_sgst),
                float(inv.total_igst),
                float(inv.discount_amount),
                float(inv.grand_total),
            ]
        )

    ws_hsn = wb.create_sheet(title="HSN_GST_Summary")
    ws_hsn.append(
        ["HSN Code", "GST %", "Qty Sold", "Taxable Value", "CGST", "SGST", "IGST", "Total"]
    )
    for cell in ws_hsn[1]:
        cell.font = Font(bold=True)
    for row in summary.get("hsn_summary", []):
        ws_hsn.append(
            [
                row["hsn_code"],
                float(row["gst_rate"]),
                float(row["total_qty"]),
                float(row["taxable_value"]),
                float(row["cgst_amount"]),
                float(row["sgst_amount"]),
                float(row["igst_amount"]),
                float(row["line_total"]),
            ]
        )

    ws_dept = wb.create_sheet(title="Department_Sales")
    ws_dept.append(["Department Code", "Department Name", "Qty Sold", "Net Sales"])
    for cell in ws_dept[1]:
        cell.font = Font(bold=True)
    for row in summary.get("department_breakdown", []):
        ws_dept.append(
            [
                row["department_code"],
                row["department_name"],
                float(row["total_qty"]),
                float(row["sales_total"]),
            ]
        )

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
