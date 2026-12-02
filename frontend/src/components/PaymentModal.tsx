import React, { useEffect, useState } from "react";
import { CheckCircle2, Plus, Trash2, X } from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import type {
  CreditNoteDTO,
  PaymentEntry,
  PaymentMode,
} from "../types/pos";
import { posApi } from "../utils/api";
import { computeBillSummary } from "../utils/gstCalc";

export const PaymentModal: React.FC = () => {
  const {
    cartItems,
    billDiscountAmount,
    setActiveModal,
    completeCheckout,
    showToast,
  } = usePosStore();

  const summary = computeBillSummary(cartItems, billDiscountAmount);
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cnStatus, setCnStatus] = useState<string | null>(null);
  const [activeCreditNotes, setActiveCreditNotes] = useState<CreditNoteDTO[]>([]);

  useEffect(() => {
    setPayments([]);
  }, [summary.grandTotal]);

  useEffect(() => {
    void (async () => {
      try {
        const list = await posApi.listCreditNotes();
        setActiveCreditNotes(list);
      } catch {
        // ignore when offline
      }
    })();
  }, []);

  const totalTendered = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const remaining = Math.max(0, Number((summary.grandTotal - totalTendered).toFixed(2)));
  const changeDue = Math.max(0, Number((totalTendered - summary.grandTotal).toFixed(2)));

  const updateRow = (idx: number, patch: Partial<PaymentEntry>) => {
    setPayments((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const addSplitRow = (mode: PaymentMode) => {
    setPayments((prev) => [
      ...prev,
      { mode, amount: remaining > 0 ? remaining : 0, reference_number: "" },
    ]);
  };

  const verifyCreditNote = async (code: string, idx: number) => {
    if (!code.trim()) return;
    try {
      const cn = await posApi.lookupCreditNote(code.trim());
      if (cn.is_redeemed) {
        setCnStatus(`Credit Note ${cn.code} is already redeemed.`);
        return;
      }
      setCnStatus(
        `Valid Credit Note ${cn.code}: ₹${Number(cn.amount).toFixed(2)} available`
      );
      updateRow(idx, {
        amount: Math.min(Number(cn.amount), remaining || summary.grandTotal),
      });
    } catch (err) {
      setCnStatus(err instanceof Error ? err.message : "Credit note lookup failed");
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (totalTendered < summary.grandTotal) {
      setError(`Collect ₹${remaining.toFixed(2)} more before finalizing.`);
      return;
    }

    const validPayments = payments.filter((p) => Number(p.amount) > 0);
    setSubmitting(true);
    try {
      await completeCheckout(validPayments);
      showToast("success", "Invoice finalized successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Split-Payment &amp; Checkout
            </h2>
            <p className="text-xs text-slate-500">
              Combine Cash, UPI, Card, or Credit Note barcodes
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="mt-4 space-y-4">
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
            <div>
              <div className="text-[11px] uppercase text-slate-500">Bill Total</div>
              <div className="font-mono text-xl font-extrabold text-amber-600">
                ₹{summary.grandTotal.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-slate-500">Tendered</div>
              <div className="font-mono text-xl font-bold text-slate-900">
                ₹{totalTendered.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-slate-500">
                {remaining > 0 ? "Balance Due" : "Change Due"}
              </div>
              <div
                className={`font-mono text-xl font-bold ${
                  remaining > 0 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                ₹{(remaining > 0 ? remaining : changeDue).toFixed(2)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(["CASH", "UPI", "CARD", "CREDIT_NOTE"] as PaymentMode[]).map(
              (mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => addSplitRow(mode)}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5 text-amber-600" />
                  Add {mode.replace("_", " ")}
                </button>
              )
            )}
          </div>

          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {payments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-5 text-center text-xs font-medium text-slate-500">
                Click <strong>+ Add CASH</strong>, <strong>+ Add UPI</strong>,{" "}
                <strong>+ Add CARD</strong>, or <strong>+ Add CREDIT NOTE</strong>{" "}
                above to add a payment.
              </div>
            ) : (
              payments.map((pay, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5"
              >
                <select
                  value={pay.mode}
                  onChange={(e) =>
                    updateRow(idx, { mode: e.target.value as PaymentMode })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">CARD</option>
                  <option value="CREDIT_NOTE">CREDIT NOTE</option>
                </select>

                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={pay.amount}
                  onChange={(e) =>
                    updateRow(idx, { amount: parseFloat(e.target.value) || 0 })
                  }
                  className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm font-bold text-amber-700 focus:border-amber-500 focus:outline-none"
                />

                <input
                  type="text"
                  value={pay.reference_number || ""}
                  onChange={(e) =>
                    updateRow(idx, { reference_number: e.target.value })
                  }
                  placeholder={
                    pay.mode === "CREDIT_NOTE"
                      ? "CN-YYMMDD-XXXXXX"
                      : pay.mode === "UPI"
                      ? "UPI Ref / UTR"
                      : pay.mode === "CARD"
                      ? "Last 4 / Auth Code"
                      : "Note (optional)"
                  }
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />

                {pay.mode === "CREDIT_NOTE" && (
                  <button
                    type="button"
                    onClick={() =>
                      void verifyCreditNote(pay.reference_number || "", idx)
                    }
                    className="rounded-lg bg-sky-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    Verify
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setPayments((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="rounded p-1.5 text-slate-400 hover:text-rose-600"
                  title="Remove payment"
                >
                  <Trash2 className="h-4 w-4" />
                </button>

                {pay.mode === "CREDIT_NOTE" && (
                  <div className="w-full pt-1">
                    <select
                      value={
                        activeCreditNotes.some(
                          (c) => c.code === (pay.reference_number || "")
                        )
                          ? pay.reference_number
                          : ""
                      }
                      onChange={(e) => {
                        const chosen = activeCreditNotes.find(
                          (c) => c.code === e.target.value
                        );
                        if (!chosen) return;
                        const otherPaid = payments.reduce(
                          (s, p, i) => (i === idx ? s : s + (Number(p.amount) || 0)),
                          0
                        );
                        const dueForRow = Math.max(
                          0,
                          Number((summary.grandTotal - otherPaid).toFixed(2))
                        );
                        updateRow(idx, {
                          reference_number: chosen.code,
                          amount: Math.min(
                            Number(chosen.amount),
                            dueForRow > 0 ? dueForRow : summary.grandTotal
                          ),
                        });
                        setCnStatus(
                          `Selected Credit Note ${chosen.code} (From ${chosen.original_invoice_number}): ₹${Number(
                            chosen.amount
                          ).toFixed(2)} available`
                        );
                      }}
                      className="w-full rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="">
                        {activeCreditNotes.length > 0
                          ? `Select past returned bill Credit Note (${activeCreditNotes.length} available)...`
                          : "No active credit notes from returned bills"}
                      </option>
                      {activeCreditNotes.map((cn) => (
                        <option key={cn.id} value={cn.code}>
                          {cn.code} — ₹{Number(cn.amount).toFixed(2)} (Returned Bill:{" "}
                          {cn.original_invoice_number})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ))
            )}
          </div>

          {payments[0]?.mode === "CASH" && payments.length === 1 && (
            <div className="flex flex-wrap gap-2">
              {[summary.grandTotal, 500, 1000, 2000, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => updateRow(0, { amount: amt })}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1 font-mono text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {amt === summary.grandTotal ? "Exact" : `₹${amt}`}
                </button>
              ))}
            </div>
          )}

          {cnStatus && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
              {cnStatus}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel (Esc)
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                payments.length === 0 ||
                totalTendered < summary.grandTotal
              }
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Processing..." : "Confirm & Print Receipt"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
