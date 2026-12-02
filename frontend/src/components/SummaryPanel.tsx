import React from "react";
import {
  CreditCard,
  History,
  PauseCircle,
  Percent,
  RotateCcw,
  Trash,
  User,
} from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import { computeBillSummary } from "../utils/gstCalc";

export const SummaryPanel: React.FC = () => {
  const {
    cartItems,
    billDiscountAmount,
    customerName,
    customerPhone,
    isInterstate,
    heldInvoiceId,
    setCustomerDetails,
    setIsInterstate,
    setActiveModal,
    holdCurrentBill,
    clearCart,
  } = usePosStore();

  const summary = computeBillSummary(cartItems, billDiscountAmount);
  const totalQtyCount = cartItems.reduce((acc, it) => acc + it.quantity, 0);

  return (
    <aside className="flex w-full shrink-0 flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:w-[352px] xl:w-96">
      <div className="space-y-2">
        <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-800">
            <User className="h-3.5 w-3.5 text-amber-600" />
            Customer
            {heldInvoiceId && (
              <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                Held
              </span>
            )}
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <span>IGST</span>
            <input
              type="checkbox"
              checked={isInterstate}
              onChange={(e) => setIsInterstate(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-600"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerDetails(e.target.value, customerPhone)}
            placeholder="Customer Name"
            className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-xs text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
          <input
            type="tel"
            value={customerPhone}
            onChange={(e) => setCustomerDetails(customerName, e.target.value)}
            placeholder="Mobile (+91)"
            className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Lines / Qty</span>
            <span className="font-mono font-semibold text-slate-900">
              {cartItems.length} / {Number(totalQtyCount.toFixed(3))}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Taxable Subtotal</span>
            <span className="font-mono font-semibold text-slate-900">
              ₹{summary.subtotal.toFixed(2)}
            </span>
          </div>
          {!isInterstate ? (
            <div className="flex justify-between text-slate-600">
              <span>CGST + SGST</span>
              <span className="font-mono font-semibold text-sky-700">
                ₹{summary.totalCgst.toFixed(2)} + ₹{summary.totalSgst.toFixed(2)}
              </span>
            </div>
          ) : (
            <div className="flex justify-between text-slate-600">
              <span>IGST</span>
              <span className="font-mono font-semibold text-sky-700">
                ₹{summary.totalIgst.toFixed(2)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Discount / Round Off</span>
            <span className="font-mono">
              <span className="font-semibold text-emerald-600">
                -₹{summary.discountAmount.toFixed(2)}
              </span>
              <span className="mx-1 text-slate-400">|</span>
              <span className="text-slate-700">
                {summary.roundOff >= 0 ? "+" : ""}
                {summary.roundOff.toFixed(2)}
              </span>
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              Grand Total
            </span>
            <span className="font-mono text-2xl font-extrabold text-amber-600">
              ₹{summary.grandTotal.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveModal("DISCOUNT")}
            disabled={cartItems.length === 0}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
          >
            <Percent className="h-3.5 w-3.5 text-emerald-600" />
            Discount (F4)
          </button>
          <button
            type="button"
            onClick={() => void holdCurrentBill()}
            disabled={cartItems.length === 0}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
          >
            <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
            Hold Bill (F6)
          </button>
          <button
            type="button"
            onClick={() => setActiveModal("HELD")}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <History className="h-3.5 w-3.5 text-sky-600" />
            Recall Held (F7)
          </button>
          <button
            type="button"
            onClick={() => setActiveModal("RETURN")}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-rose-600" />
            Return / Exch (F8)
          </button>
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={clearCart}
            disabled={cartItems.length === 0}
            title="Clear current cart"
            className="flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <Trash className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveModal("PAYMENT")}
            disabled={cartItems.length === 0}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-extrabold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
          >
            <CreditCard className="h-4 w-4" />
            CHECKOUT &amp; PAY (F12)
          </button>
        </div>
      </div>
    </aside>
  );
};
