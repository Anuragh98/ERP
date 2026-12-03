import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  History,
  Percent,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import type { CatalogVariant, DailyReportSummary, InvoiceDTO } from "../types/pos";
import { posApi } from "../utils/api";
import { playSuccessBeep } from "../utils/audioFeedback";
import { offlineDb } from "../utils/offlineDb";

export const ProductSearchModal: React.FC = () => {
  const { setActiveModal, requestWeightOrAdd } = usePosStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogVariant[]>([]);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    inputRef.current?.focus();
    setResults(offlineDb.searchLocal(""));
  }, []);

  useEffect(() => {
    itemRefs.current[cursor]?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  useEffect(() => {
    const local = offlineDb.searchLocal(query);
    setResults(local);
    setCursor(0);
  }, [query]);

  const handleSelect = (variant: CatalogVariant) => {
    playSuccessBeep();
    setActiveModal(null);
    requestWeightOrAdd(variant);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(results.length - 1, c + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === "Enter" && results[cursor]) {
      e.preventDefault();
      handleSelect(results[cursor]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-16 backdrop-blur-sm">
      <div
        className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <Search className="h-5 w-5 text-amber-600" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by product name, SKU, barcode, PLU, or HSN..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 max-h-96 divide-y divide-slate-200 overflow-y-auto">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No matching catalog variants found.
            </div>
          ) : (
            results.map((v, idx) => (
              <button
                key={v.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                onClick={() => handleSelect(v)}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-left transition ${
                  idx === cursor ? "bg-amber-50" : "hover:bg-slate-50"
                }`}
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {v.product_name}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      {v.size} {v.color}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-slate-500">
                    {v.department_code} • SKU: {v.sku} • Barcode: {v.barcode}
                    {v.plu_code ? ` • PLU: ${v.plu_code}` : ""}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-sm font-bold text-amber-700">
                    ₹{Number(v.selling_price).toFixed(2)} / {v.unit_type}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    Stock: {Number(v.stock_qty).toFixed(v.unit_type === "PCS" ? 0 : 3)}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const DiscountModal: React.FC = () => {
  const {
    cartItems,
    selectedIndex,
    billDiscountAmount,
    applyItemDiscount,
    setBillDiscountAmount,
    setActiveModal,
  } = usePosStore();

  const activeItem =
    selectedIndex >= 0 && selectedIndex < cartItems.length
      ? cartItems[selectedIndex]
      : null;

  const [itemDiscPct, setItemDiscPct] = useState<string>(
    activeItem ? String(activeItem.discountPercent) : "0"
  );
  const [billDiscRs, setBillDiscRs] = useState<string>(String(billDiscountAmount));

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeItem) {
      applyItemDiscount(selectedIndex, parseFloat(itemDiscPct) || 0);
    }
    setBillDiscountAmount(parseFloat(billDiscRs) || 0);
    setActiveModal(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSave}
        className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Percent className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              Apply Discount (F4)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activeItem && (
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Selected Item Discount % ({activeItem.variant.product_name})
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="100"
              autoFocus
              value={itemDiscPct}
              onChange={(e) => setItemDiscPct(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Bill-Level Flat Discount (₹)
          </label>
          <input
            type="number"
            step="1"
            min="0"
            value={billDiscRs}
            onChange={(e) => setBillDiscRs(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
          >
            Apply Discount
          </button>
        </div>
      </form>
    </div>
  );
};

export const HeldBillsModal: React.FC = () => {
  const { setActiveModal, recallHeldBill, showToast } = usePosStore();
  const [heldBills, setHeldBills] = useState<InvoiceDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const list = await posApi.getHeldBills();
      setHeldBills(list);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Failed to load held bills"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleDiscard = async (id: number) => {
    await posApi.deleteHeldBill(id);
    await load();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">
              Recall Held Bills (F7)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Loading parked bills...
            </div>
          ) : heldBills.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No parked bills currently held. Press F6 on an active cart to park one.
            </div>
          ) : (
            heldBills.map((hb) => (
              <div
                key={hb.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div>
                  <div className="font-mono text-sm font-bold text-amber-700">
                    {hb.invoice_number} — ₹{Number(hb.grand_total).toFixed(2)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {hb.customer_name} • {hb.items.length} line(s) •{" "}
                    {new Date(hb.created_at).toLocaleTimeString("en-IN")}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDiscard(hb.id)}
                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Discard held bill"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => recallHeldBill(hb)}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-sky-700"
                  >
                    Recall to Cart
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const ReturnLookupModal: React.FC = () => {
  const { setActiveModal, showToast } = usePosStore();
  const [billNumber, setBillNumber] = useState("");
  const [suggestions, setSuggestions] = useState<InvoiceDTO[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceDTO | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});
  const [issuedCn, setIssuedCn] = useState<{ code: string; amount: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const selectInvoice = (inv: InvoiceDTO) => {
    setInvoice(inv);
    setBillNumber(inv.invoice_number);
    setError(null);
    setIssuedCn(null);
    const init: Record<number, number> = {};
    for (const item of inv.items) {
      init[item.id] = 0;
    }
    setReturnQtys(init);
  };

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        setLoadingSuggestions(true);
        try {
          const list = await posApi.listInvoices({
            q: billNumber.trim() || undefined,
          });
          if (!cancelled) {
            setSuggestions(
              list.filter(
                (inv) =>
                  inv.status === "PAID" || inv.status === "PARTIAL_RETURN"
              )
            );
          }
        } catch {
          if (!cancelled) setSuggestions([]);
        } finally {
          if (!cancelled) setLoadingSuggestions(false);
        }
      })();
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [billNumber]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIssuedCn(null);
    try {
      const inv = await posApi.lookupInvoice(billNumber);
      selectInvoice(inv);
    } catch (err) {
      setInvoice(null);
      setError(err instanceof Error ? err.message : "Invoice not found");
    }
  };

  const handleProcessReturn = async () => {
    if (!invoice) return;
    const selected = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([id, qty]) => ({ invoice_item_id: Number(id), return_qty: qty }));
    if (selected.length === 0) {
      setError("Enter at least one return quantity > 0.");
      return;
    }
    try {
      const res = await posApi.processReturn(invoice.id, selected);
      setInvoice(res.invoice);
      setIssuedCn({
        code: res.credit_note.code,
        amount: Number(res.credit_note.amount),
      });
      showToast(
        "success",
        `Credit Note ${res.credit_note.code} issued for ₹${Number(
          res.credit_note.amount
        ).toFixed(2)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Return failed");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-rose-600" />
            <h2 className="text-base font-bold text-slate-900">
              Return / Exchange Lookup (F8)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleLookup} className="flex gap-2">
          <input
            type="text"
            autoFocus
            value={billNumber}
            onChange={(e) => {
              setBillNumber(e.target.value);
              if (invoice && e.target.value !== invoice.invoice_number) {
                setInvoice(null);
                setIssuedCn(null);
              }
            }}
            placeholder="Type invoice no, customer name, or phone..."
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-600"
          >
            Lookup Bill
          </button>
        </form>

        {!invoice && (
          <div className="rounded-xl border border-slate-200 bg-slate-50">
            <div className="border-b border-slate-200 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {loadingSuggestions
                ? "Searching past bills..."
                : `Matching Past Invoices (${suggestions.length}) — Click to select`}
            </div>
            <div className="max-h-48 divide-y divide-slate-200 overflow-y-auto bg-white rounded-b-xl">
              {suggestions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  No matching returnable invoices found.
                </div>
              ) : (
                suggestions.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => selectInvoice(inv)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-amber-50"
                  >
                    <div>
                      <span className="font-mono font-bold text-amber-700">
                        {inv.invoice_number}
                      </span>{" "}
                      <span className="text-slate-700">
                        • {inv.customer_name || "Walk-in"}{" "}
                        {inv.customer_phone ? `(${inv.customer_phone})` : ""}
                      </span>
                      <div className="text-[11px] text-slate-400">
                        {new Date(inv.created_at).toLocaleString("en-IN")} •{" "}
                        {inv.items.length} item(s)
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold text-slate-900">
                        ₹{Number(inv.grand_total).toFixed(2)}
                      </div>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {inv.status}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {issuedCn && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Credit Note Issued:{" "}
            <span className="font-mono font-extrabold text-emerald-950">
              {issuedCn.code}
            </span>{" "}
            — Value:{" "}
            <span className="font-mono font-bold">
              ₹{issuedCn.amount.toFixed(2)}
            </span>{" "}
            (Redeemable in Split-Payment F12)
          </div>
        )}

        {invoice && (
          <div className="space-y-3">
            <div className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span>
                Invoice:{" "}
                <strong className="text-amber-700">
                  {invoice.invoice_number}
                </strong>{" "}
                ({invoice.status})
              </span>
              <span>Grand Total: ₹{Number(invoice.grand_total).toFixed(2)}</span>
            </div>

            <div className="max-h-60 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
              {invoice.items.map((item) => {
                const maxReturnable =
                  Number(item.quantity) - Number(item.returned_qty);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {item.product_name}
                      </div>
                      <div className="text-slate-500">
                        Sold: {item.quantity} | Already Returned:{" "}
                        {item.returned_qty} | Line Total: ₹
                        {Number(item.line_total).toFixed(2)}
                      </div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={maxReturnable}
                      step={item.unit_type === "PCS" ? "1" : "0.001"}
                      disabled={maxReturnable <= 0}
                      value={returnQtys[item.id] ?? 0}
                      onChange={(e) =>
                        setReturnQtys((prev) => ({
                          ...prev,
                          [item.id]: parseFloat(e.target.value) || 0,
                        }))
                      }
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-slate-900"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleProcessReturn()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700"
              >
                Process Return &amp; Issue Credit Note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const ReportsModal: React.FC = () => {
  const { setActiveModal } = usePosStore();
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    new Date().toLocaleDateString("en-CA")
  );
  const [summary, setSummary] = useState<DailyReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await posApi.getDailySummary(selectedDate);
        setSummary(res);
      } catch (err) {
        setSummary(null);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load GST report (check backend server)."
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [selectedDate]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">
              Daily GST &amp; Department Sales Summary
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800"
            />
            <a
              href={`/api/reports/export/?format=csv&date=${encodeURIComponent(selectedDate)}`}
              className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </a>
            <a
              href={`/api/reports/export/?format=xlsx&date=${encodeURIComponent(selectedDate)}`}
              className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" />
              GST Excel (.xlsx)
            </a>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Loading GST &amp; counter report...
          </div>
        ) : error || !summary ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-xs text-rose-700">
            {error || "No report data available."}
          </div>
        ) : (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] uppercase text-slate-500">Bills</div>
                <div className="font-mono text-2xl font-bold text-slate-900">
                  {summary.invoice_count}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] uppercase text-slate-500">
                  Net Sales
                </div>
                <div className="font-mono text-2xl font-bold text-amber-600">
                  ₹{summary.grand_total.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] uppercase text-slate-500">
                  Total GST (CGST+SGST{summary.total_igst > 0 ? "+IGST" : ""})
                </div>
                <div className="font-mono text-lg font-bold text-sky-700">
                  ₹
                  {(
                    summary.total_cgst +
                    summary.total_sgst +
                    summary.total_igst
                  ).toFixed(2)}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  C: ₹{summary.total_cgst.toFixed(2)} | S: ₹
                  {summary.total_sgst.toFixed(2)}
                  {summary.total_igst > 0
                    ? ` | I: ₹${summary.total_igst.toFixed(2)}`
                    : ""}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] uppercase text-slate-500">
                  Discounts
                </div>
                <div className="font-mono text-lg font-bold text-emerald-600">
                  ₹{summary.discount_amount.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <h3 className="mb-2 text-xs font-bold uppercase text-slate-500">
                  Payment Modes
                </h3>
                {summary.payment_breakdown.length === 0 ? (
                  <div className="text-xs text-slate-400">
                    No payments on {selectedDate}.
                  </div>
                ) : (
                  summary.payment_breakdown.map((p) => (
                    <div key={p.mode} className="flex justify-between py-1 text-xs">
                      <span className="font-semibold text-slate-700">
                        {p.mode}
                      </span>
                      <span className="font-mono font-bold text-amber-700">
                        ₹{p.total.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <h3 className="mb-2 text-xs font-bold uppercase text-slate-500">
                  Department Sales
                </h3>
                {summary.department_breakdown.length === 0 ? (
                  <div className="text-xs text-slate-400">
                    No sales on {selectedDate}.
                  </div>
                ) : (
                  summary.department_breakdown.map((d) => (
                    <div
                      key={d.department_code}
                      className="flex justify-between py-1 text-xs"
                    >
                      <span className="font-semibold text-slate-700">
                        {d.department_name}
                      </span>
                      <span className="font-mono font-bold text-emerald-700">
                        ₹{d.sales_total.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <h3 className="mb-2 text-xs font-bold uppercase text-slate-500">
                HSN &amp; GST Slab Breakdown
              </h3>
              {summary.hsn_summary.length === 0 ? (
                <div className="text-xs text-slate-400">
                  No HSN GST entries on {selectedDate}.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="px-2.5 py-2">HSN</th>
                        <th className="px-2.5 py-2 text-right">GST %</th>
                        <th className="px-2.5 py-2 text-right">Qty</th>
                        <th className="px-2.5 py-2 text-right">Taxable (₹)</th>
                        <th className="px-2.5 py-2 text-right">CGST (₹)</th>
                        <th className="px-2.5 py-2 text-right">SGST (₹)</th>
                        <th className="px-2.5 py-2 text-right">IGST (₹)</th>
                        <th className="px-2.5 py-2 text-right">Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {summary.hsn_summary.map((row, idx) => (
                        <tr key={`${row.hsn_code}-${row.gst_rate}-${idx}`}>
                          <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-800">
                            {row.hsn_code}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-sky-700">
                            {row.gst_rate}%
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                            {row.total_qty}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-800">
                            {row.taxable_value.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                            {row.cgst_amount.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                            {row.sgst_amount.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                            {row.igst_amount.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono font-bold text-slate-900">
                            {row.line_total.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
