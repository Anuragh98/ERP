import React, { useEffect, useRef } from "react";
import { Minus, Plus, Scale, Trash2 } from "lucide-react";

import { usePosStore } from "../store/usePosStore";

export const BillingGrid: React.FC = () => {
  const {
    cartItems,
    selectedIndex,
    setSelectedIndex,
    updateQuantity,
    openWeightPromptForRow,
    removeItem,
  } = usePosStore();

  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  useEffect(() => {
    if (selectedIndex >= 0) {
      rowRefs.current[selectedIndex]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [selectedIndex, cartItems.length]);

  if (cartItems.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
        <div className="mb-3 rounded-full bg-amber-100 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-amber-800">
          Ready For High-Speed Billing
        </div>
        <h2 className="text-xl font-bold text-slate-800">
          Scan any Barcode, Weighing-Scale Label, or Press F2 to Search
        </h2>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
          <tr className="border-b border-slate-200">
            <th className="w-10 px-3 py-2.5 text-center">#</th>
            <th className="px-3 py-2.5">Item / SKU / HSN</th>
            <th className="w-24 px-3 py-2.5 text-center">Dept</th>
            <th className="w-36 px-3 py-2.5 text-center">Qty</th>
            <th className="w-24 px-3 py-2.5 text-right">Rate (₹)</th>
            <th className="w-20 px-3 py-2.5 text-right">Disc%</th>
            <th className="w-24 px-3 py-2.5 text-right">GST</th>
            <th className="w-28 px-3 py-2.5 text-right">Total (₹)</th>
            <th className="w-12 px-2 py-2.5 text-center"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {cartItems.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            const v = item.variant;
            const step = v.unit_type === "KG" ? 0.25 : 1;
            return (
              <tr
                key={`${v.id}-${idx}`}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                onClick={() => setSelectedIndex(idx)}
                className={`scroll-mt-10 cursor-pointer transition-colors ${
                  isSelected
                    ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                    : "hover:bg-slate-50"
                }`}
              >
                <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-500">
                  {idx + 1}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {v.product_name}
                    </span>
                    {v.is_apparel_slab && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                        SLAB
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {v.sku}
                    </span>
                    {v.size && <span>• {v.size}</span>}
                    {v.color && <span>• {v.color}</span>}
                    <span>• HSN {v.hsn_code}</span>
                    <span className="text-slate-400">
                      (Stock:{" "}
                      {Number(v.stock_qty).toFixed(
                        v.unit_type === "PCS" ? 0 : 3
                      )}{" "}
                      {v.unit_type})
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-center">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 ring-1 ring-slate-200">
                    {v.department_code || "GEN"}
                  </span>
                </td>
                <td
                  className="px-3 py-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateQuantity(
                          idx,
                          Number((item.quantity - step).toFixed(3))
                        )
                      }
                      className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                      title="Decrease quantity"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      step={v.unit_type === "PCS" ? "1" : "0.001"}
                      min="0.001"
                      value={item.quantity}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!Number.isNaN(val)) {
                          updateQuantity(idx, val);
                        }
                      }}
                      className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-mono text-xs font-bold text-amber-700 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateQuantity(
                          idx,
                          Number((item.quantity + step).toFixed(3))
                        )
                      }
                      className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                      title="Increase quantity"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <span className="ml-0.5 text-[10px] font-semibold text-slate-500">
                      {v.unit_type}
                    </span>
                    {(v.unit_type === "KG" || v.unit_type === "MTR") && (
                      <button
                        type="button"
                        onClick={() => openWeightPromptForRow(idx)}
                        className="ml-0.5 rounded border border-amber-300 bg-amber-50 p-1 text-amber-700 hover:bg-amber-100"
                        title="Open weight / scale prompt"
                      >
                        <Scale className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                  {item.unitPrice.toFixed(2)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono">
                  {item.discountPercent > 0 ? (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      -{item.discountPercent}%
                    </span>
                  ) : (
                    <span className="text-slate-400">0%</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="font-mono text-xs font-semibold text-sky-700">
                    {item.effectiveGstRate}%
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    ₹{(item.cgstAmount + item.sgstAmount + item.igstAmount).toFixed(2)}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-base font-bold text-slate-900">
                  {item.lineTotal.toFixed(2)}
                </td>
                <td
                  className="px-2 py-2.5 text-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Remove row (Delete)"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
