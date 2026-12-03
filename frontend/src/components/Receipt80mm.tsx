import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Printer, Receipt, X } from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import { posApi } from "../utils/api";

export const Receipt80mm: React.FC = () => {
  const { lastCompletedInvoice, setActiveModal, showToast, retryFailedInvoice } =
    usePosStore();
  const [escposInfo, setEscposInfo] = useState<string | null>(null);

  if (!lastCompletedInvoice) return null;

  const inv = lastCompletedInvoice;

  const handleThermalPrint = async () => {
    if (inv.id < 0 || inv.is_offline_queued) {
      window.print();
      return;
    }
    try {
      const res = await posApi.printEscpos(inv.id);
      setEscposInfo(
        `ESC/POS stream ready (${res.printer_mode}, ${res.escpos_byte_length} bytes)`
      );
      showToast("success", "Sent 80mm receipt to ESC/POS printer adapter.");
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "ESC/POS print failed"
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              80mm Thermal Tax Invoice
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {inv.is_offline_queued ? (
          inv.sync_status === "FAILED" ? (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  DB sync failed: {inv.sync_error || "Check stock or network"}
                </span>
              </span>
              {inv.client_offline_id && (
                <button
                  type="button"
                  onClick={() => void retryFailedInvoice(inv.client_offline_id!)}
                  className="shrink-0 rounded bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800">
              <Clock className="h-3.5 w-3.5 shrink-0 text-sky-600" />
              <span>
                {inv.sync_status === "SYNCING"
                  ? "Saving to MySQL in background..."
                  : "Queued safely — will sync to MySQL automatically."}
              </span>
            </div>
          )
        ) : (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>Committed to MySQL ({inv.invoice_number})</span>
          </div>
        )}

        <div className="mt-3 flex-1 overflow-y-auto rounded-lg bg-slate-100 p-3">
          <div
            id="thermal-receipt-80mm"
            className="mx-auto w-[302px] bg-white p-3 font-mono text-[11px] leading-snug text-black shadow"
          >
            <div className="text-center">
              <div className="text-sm font-extrabold">
                RETAIL BAZAAR INDIA PVT. LTD.
              </div>
              <div>42, MG Road, Bengaluru - 560001</div>
              <div>GSTIN: 29AABCM1234F1Z5</div>
              <div>TAX INVOICE</div>
            </div>

            <div className="my-2 border-y border-dashed border-black py-1">
              <div className="flex justify-between">
                <span>Bill: {inv.invoice_number}</span>
                <span>{inv.counter_id}</span>
              </div>
              <div>
                Date: {new Date(inv.created_at).toLocaleString("en-IN")}
              </div>
              <div>
                Cust: {inv.customer_name} {inv.customer_phone}
              </div>
              {inv.is_offline_queued && (
                <div className="font-bold">[OFFLINE QUEUED COPY]</div>
              )}
            </div>

            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-dashed border-black">
                  <th className="py-0.5">ITEM</th>
                  <th className="py-0.5 text-right">QTY</th>
                  <th className="py-0.5 text-right">RATE</th>
                  <th className="py-0.5 text-right">AMT</th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((item, i) => (
                  <React.Fragment key={i}>
                    <tr>
                      <td colSpan={4} className="pt-1 font-bold">
                        {item.product_name} (HSN {item.hsn_code})
                      </td>
                    </tr>
                    <tr>
                      <td className="text-[10px] text-neutral-700">
                        {item.sku} | GST {(item.cgst_rate + item.sgst_rate + item.igst_rate).toFixed(0)}%
                      </td>
                      <td className="text-right">
                        {item.unit_type === "PCS"
                          ? Number(item.quantity)
                          : Number(item.quantity).toFixed(3)}
                      </td>
                      <td className="text-right">
                        {Number(item.unit_price).toFixed(2)}
                      </td>
                      <td className="text-right font-bold">
                        {Number(item.line_total).toFixed(2)}
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>

            <div className="mt-2 border-t border-dashed border-black pt-1.5 space-y-0.5">
              <div className="flex justify-between">
                <span>Taxable Subtotal</span>
                <span>{Number(inv.subtotal).toFixed(2)}</span>
              </div>
              {Number(inv.total_cgst) > 0 && (
                <div className="flex justify-between">
                  <span>CGST</span>
                  <span>{Number(inv.total_cgst).toFixed(2)}</span>
                </div>
              )}
              {Number(inv.total_sgst) > 0 && (
                <div className="flex justify-between">
                  <span>SGST</span>
                  <span>{Number(inv.total_sgst).toFixed(2)}</span>
                </div>
              )}
              {Number(inv.total_igst) > 0 && (
                <div className="flex justify-between">
                  <span>IGST</span>
                  <span>{Number(inv.total_igst).toFixed(2)}</span>
                </div>
              )}
              {Number(inv.discount_amount) > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-{Number(inv.discount_amount).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Round Off</span>
                <span>{Number(inv.round_off).toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-y border-black py-1 text-sm font-extrabold">
                <span>GRAND TOTAL</span>
                <span>Rs.{Number(inv.grand_total).toFixed(2)}</span>
              </div>
            </div>

            <div className="mt-1.5 space-y-0.5">
              {inv.payments.map((p, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>
                    Paid ({p.mode}) {p.reference_number || ""}
                  </span>
                  <span>{Number(p.amount).toFixed(2)}</span>
                </div>
              ))}
              {inv.change_due !== undefined && inv.change_due > 0 && (
                <div className="flex justify-between font-bold">
                  <span>Change Returned</span>
                  <span>{Number(inv.change_due).toFixed(2)}</span>
                </div>
              )}
            </div>

            <div className="mt-3 border-t border-dashed border-black pt-2 text-center">
              <div className="mx-auto mb-1 flex h-8 w-48 items-stretch justify-center gap-[2px]">
                {inv.invoice_number.split("").map((ch, idx) => (
                  <span
                    key={idx}
                    className="inline-block bg-black"
                    style={{
                      width: `${(ch.charCodeAt(0) % 3) + 1}px`,
                    }}
                  />
                ))}
              </div>
              <div className="font-bold">{inv.invoice_number}</div>
              <div className="mt-1">Thank you for shopping with us!</div>
              <div>Exchange within 7 days with bill.</div>
            </div>
          </div>
        </div>

        {escposInfo && (
          <div className="mt-2 rounded bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-center text-xs text-emerald-700">
            {escposInfo}
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Browser Print
          </button>
          <button
            type="button"
            onClick={() => void handleThermalPrint()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-white hover:bg-amber-600"
          >
            <Printer className="h-4 w-4" />
            ESC/POS 80mm
          </button>
        </div>
      </div>
    </div>
  );
};
