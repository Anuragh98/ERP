import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Clock,
  FileText,
  PackagePlus,
  Printer,
  RefreshCw,
  X,
} from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import type { InvoiceDTO } from "../types/pos";
import { posApi } from "../utils/api";

export const PastBillsModal: React.FC = () => {
  const {
    setActiveModal,
    setLastCompletedInvoice,
    showToast,
    offlineQueue,
    recentInvoices,
    refreshRecentInvoices,
    retryFailedInvoice,
  } = usePosStore();
  const [serverInvoices, setServerInvoices] = useState<InvoiceDTO[]>(recentInvoices);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  useEffect(() => {
    if (!q.trim() && !dateFilter && !statusFilter) {
      setServerInvoices(recentInvoices);
    }
  }, [recentInvoices, q, dateFilter, statusFilter]);

  const fetchInvoices = async () => {
    setRefreshing(true);
    try {
      const data = await refreshRecentInvoices({
        q: q.trim() || undefined,
        date: dateFilter || undefined,
        status: statusFilter || undefined,
      });
      setServerInvoices(data);
    } catch (err) {
      if (serverInvoices.length === 0 && offlineQueue.length === 0) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Failed to load past invoices"
        );
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchInvoices();
  }, [statusFilter, dateFilter]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchInvoices();
  };

  const invoices = useMemo(() => {
    const cleanQ = q.trim().toLowerCase();
    const queuedMatches = [...offlineQueue]
      .reverse()
      .map((entry) => ({
        ...entry.preview_invoice,
        sync_status: entry.sync_status ?? "PENDING",
        sync_error: entry.last_error,
        is_offline_queued: true,
      }))
      .filter((inv) => {
        if (statusFilter && inv.status !== statusFilter) return false;
        if (dateFilter && !inv.created_at.slice(0, 10).startsWith(dateFilter)) {
          return false;
        }
        if (cleanQ) {
          const hay = `${inv.invoice_number} ${inv.customer_name} ${inv.customer_phone}`.toLowerCase();
          if (!hay.includes(cleanQ)) return false;
        }
        return true;
      });

    const queuedIds = new Set(
      queuedMatches
        .map((inv) => inv.client_offline_id)
        .filter((id): id is string => Boolean(id))
    );

    const serverFiltered = serverInvoices.filter(
      (inv) =>
        !inv.client_offline_id || !queuedIds.has(inv.client_offline_id)
    );
    return [...queuedMatches, ...serverFiltered];
  }, [offlineQueue, serverInvoices, q, dateFilter, statusFilter]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">
              Past Bills &amp; Invoice History
            </h2>
            {refreshing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Refreshing...
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search invoice no (INV/...), customer name, or phone..."
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 font-mono text-xs text-slate-800"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-slate-800"
          >
            <option value="">All Finalized</option>
            <option value="PAID">Paid</option>
            <option value="PARTIAL_RETURN">Partial Return</option>
            <option value="RETURNED">Returned</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-600"
          >
            Search
          </button>
        </form>

        <div className="mt-3 flex-1 overflow-auto rounded-xl border border-slate-200">
          {refreshing && invoices.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Loading past invoices...
            </div>
          ) : invoices.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No matching invoices found.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="px-3 py-2.5">Invoice #</th>
                  <th className="px-3 py-2.5">Date &amp; Time</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Items / Payments</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Total (₹)</th>
                  <th className="px-3 py-2.5 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-amber-700">
                      {inv.invoice_number}
                      {inv.is_offline_queued && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {inv.sync_status === "FAILED" ? (
                            <>
                              <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                                <AlertTriangle className="h-3 w-3" />
                                Sync Failed
                              </span>
                              {inv.client_offline_id && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void retryFailedInvoice(inv.client_offline_id!)
                                  }
                                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                                >
                                  Retry
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200">
                              <Clock className="h-3 w-3" />
                              {inv.sync_status === "SYNCING"
                                ? "Syncing to DB..."
                                : "Queued for DB"}
                            </span>
                          )}
                        </div>
                      )}
                      {inv.sync_error && inv.sync_status === "FAILED" && (
                        <div className="mt-0.5 max-w-[220px] truncate text-[10px] font-normal text-rose-600" title={inv.sync_error}>
                          {inv.sync_error}
                        </div>
                      )}
                      {inv.issued_credit_notes &&
                        inv.issued_credit_notes.length > 0 && (
                          <div className="mt-0.5 text-[10px] text-emerald-700">
                            CN:{" "}
                            {inv.issued_credit_notes
                              .map((c) => c.code)
                              .join(", ")}
                          </div>
                        )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {new Date(inv.created_at).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">
                        {inv.customer_name || "Walk-in"}
                      </div>
                      {inv.customer_phone && (
                        <div className="font-mono text-[11px] text-slate-500">
                          {inv.customer_phone}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      <div>{inv.items.length} line(s)</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {inv.payments
                          .map((p) => `${p.mode} ₹${Number(p.amount).toFixed(0)}`)
                          .join(" + ")}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                          inv.status === "PAID"
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : inv.status === "RETURNED"
                            ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                            : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                      ₹{Number(inv.grand_total).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setLastCompletedInvoice(inv);
                          setActiveModal("RECEIPT");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <Printer className="h-3.5 w-3.5 text-amber-600" />
                        80mm
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export const StockInwardModal: React.FC = () => {
  const {
    catalogVariants,
    catalogQueue,
    stockLedger,
    setActiveModal,
    showToast,
    queueStockAdjustment,
    queueNewProduct,
    queuePriceUpdate,
    refreshStockLedger,
    retryFailedCatalogOp,
  } = usePosStore();
  const [tab, setTab] = useState<"STOCK" | "EDIT_PRICE" | "NEW_PRODUCT">("STOCK");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number>(
    catalogVariants[0]?.id ?? 0
  );
  const [deltaQty, setDeltaQty] = useState("10");
  const [reason, setReason] = useState<"PURCHASE" | "ADJUSTMENT">("PURCHASE");
  const [referenceId, setReferenceId] = useState("GRN-INWARD");
  const [submitting, setSubmitting] = useState(false);

  const [departments, setDepartments] = useState<
    Array<{ id: number; name: string; code: string }>
  >(() => {
    const seen = new Map<number, { id: number; name: string; code: string }>();
    for (const v of catalogVariants) {
      if (v.department_id > 0 && !seen.has(v.department_id)) {
        seen.set(v.department_id, {
          id: v.department_id,
          name: v.department_name,
          code: v.department_code,
        });
      }
    }
    return Array.from(seen.values());
  });
  const [newDeptId, setNewDeptId] = useState<number>(
    () => catalogVariants.find((v) => v.department_id > 0)?.department_id ?? 0
  );
  const [newCategoryName, setNewCategoryName] = useState("General");
  const [newProductName, setNewProductName] = useState("");
  const [newHsn, setNewHsn] = useState("6205");
  const [newTaxInclusive, setNewTaxInclusive] = useState(true);
  const [newApparelSlab, setNewApparelSlab] = useState(false);
  const [newSku, setNewSku] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newPlu, setNewPlu] = useState("");
  const [newSize, setNewSize] = useState("");
  const [newColor, setNewColor] = useState("");
  const [newUnitType, setNewUnitType] = useState<"PCS" | "KG" | "MTR">("PCS");
  const [newMrp, setNewMrp] = useState("");
  const [newSellingPrice, setNewSellingPrice] = useState("");
  const [newCostPrice, setNewCostPrice] = useState("0");
  const [newGstRate, setNewGstRate] = useState("5");
  const [newOpeningStock, setNewOpeningStock] = useState("10");
  const [newError, setNewError] = useState<string | null>(null);
  const [editMrp, setEditMrp] = useState("");
  const [editSellingPrice, setEditSellingPrice] = useState("");
  const [editCostPrice, setEditCostPrice] = useState("");
  const [editGstRate, setEditGstRate] = useState("5");
  const [pendingConfirm, setPendingConfirm] = useState<
    | null
    | { kind: "STOCK"; qty: number }
    | { kind: "NEW_PRODUCT" }
    | {
        kind: "EDIT_PRICE";
        mrp: number;
        sellingPrice: number;
        costPrice: number;
        gstRate: number;
      }
  >(null);

  const filteredVariants = catalogVariants.filter((v) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      v.product_name.toLowerCase().includes(q) ||
      v.sku.toLowerCase().includes(q) ||
      v.barcode.toLowerCase().includes(q) ||
      (v.plu_code && v.plu_code.includes(q))
    );
  });

  const selectedVariant =
    filteredVariants.find((v) => v.id === selectedId) || filteredVariants[0];

  useEffect(() => {
    if (selectedVariant) {
      setEditMrp(String(selectedVariant.mrp));
      setEditSellingPrice(String(selectedVariant.selling_price));
      setEditCostPrice(String(selectedVariant.cost_price));
      setEditGstRate(String(Number(selectedVariant.gst_rate)));
    }
  }, [
    selectedVariant?.id,
    selectedVariant?.mrp,
    selectedVariant?.selling_price,
    selectedVariant?.cost_price,
    selectedVariant?.gst_rate,
  ]);

  useEffect(() => {
    void refreshStockLedger().catch(() => {});
    void (async () => {
      try {
        const depts = await posApi.getDepartments();
        setDepartments(depts);
        if (depts.length > 0 && !newDeptId) setNewDeptId(depts[0].id);
      } catch {
        // ignore offline; cached departments from catalogVariants remain available
      }
    })();
  }, []);

  const handleCreateProduct = (e: React.FormEvent) => {
    e.preventDefault();
    setNewError(null);
    if (!newDeptId) {
      setNewError("Select a department.");
      return;
    }
    if (!newProductName.trim() || !newSku.trim() || !newHsn.trim()) {
      setNewError("Product Name, SKU, and HSN Code are required.");
      return;
    }
    setPendingConfirm({ kind: "NEW_PRODUCT" });
  };

  const executeCreateProduct = async () => {
    setPendingConfirm(null);
    setSubmitting(true);
    try {
      const dept = departments.find((d) => d.id === newDeptId);
      const created = await queueNewProduct({
        department_id: newDeptId,
        departmentName: dept?.name || "General",
        departmentCode: dept?.code || "GEN",
        category_name: newCategoryName.trim() || "General",
        product_name: newProductName.trim(),
        hsn_code: newHsn.trim(),
        tax_inclusive: newTaxInclusive,
        is_apparel_slab: newApparelSlab,
        sku: newSku.trim().toUpperCase(),
        barcode: newBarcode.trim(),
        plu_code: newPlu.trim(),
        size: newSize.trim(),
        color: newColor.trim(),
        unit_type: newUnitType,
        mrp: parseFloat(newMrp) || 0,
        selling_price: parseFloat(newSellingPrice) || 0,
        cost_price: parseFloat(newCostPrice) || 0,
        gst_rate: parseFloat(newGstRate) || 0,
        opening_stock: parseFloat(newOpeningStock) || 0,
      });
      showToast(
        "success",
        `Added ${created.product_name} [${created.sku}] — syncing to DB in background.`
      );
      setSelectedId(created.id);
      setNewProductName("");
      setNewSku("");
      setNewBarcode("");
      setNewPlu("");
      setNewSize("");
      setNewColor("");
      setNewMrp("");
      setNewSellingPrice("");
      setTab("STOCK");
    } catch (err) {
      setNewError(
        err instanceof Error ? err.message : "Failed to create product"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVariant) return;
    const qty = parseFloat(deltaQty);
    if (Number.isNaN(qty) || qty === 0) {
      showToast("error", "Enter a non-zero stock quantity.");
      return;
    }
    setPendingConfirm({ kind: "STOCK", qty });
  };

  const executeAdjust = async (qty: number) => {
    if (!selectedVariant) return;
    setPendingConfirm(null);
    setSubmitting(true);
    try {
      const entry = await queueStockAdjustment({
        variant: selectedVariant,
        deltaQty: qty,
        reason,
        referenceId: referenceId.trim() || "MANUAL-INWARD",
      });
      showToast(
        "success",
        `Updated ${entry.sku} (${qty > 0 ? `+${qty}` : qty}) -> Balance: ${entry.balance_after} (syncing to DB)`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Stock update failed"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditPrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVariant) return;
    const mrpVal = parseFloat(editMrp);
    const spVal = parseFloat(editSellingPrice);
    const cpVal = parseFloat(editCostPrice);
    const gstVal = parseFloat(editGstRate);
    if (
      Number.isNaN(mrpVal) ||
      Number.isNaN(spVal) ||
      mrpVal < 0 ||
      spVal < 0 ||
      Number.isNaN(cpVal) ||
      cpVal < 0
    ) {
      showToast("error", "Enter valid non-negative price values.");
      return;
    }
    setPendingConfirm({
      kind: "EDIT_PRICE",
      mrp: mrpVal,
      sellingPrice: spVal,
      costPrice: cpVal,
      gstRate: Number.isNaN(gstVal) ? Number(selectedVariant.gst_rate) : gstVal,
    });
  };

  const executeEditPrice = async (payload: {
    mrp: number;
    sellingPrice: number;
    costPrice: number;
    gstRate: number;
  }) => {
    if (!selectedVariant) return;
    setPendingConfirm(null);
    setSubmitting(true);
    try {
      await queuePriceUpdate({
        variant: selectedVariant,
        mrp: payload.mrp,
        selling_price: payload.sellingPrice,
        cost_price: payload.costPrice,
        gst_rate: payload.gstRate,
      });
      showToast(
        "success",
        `Updated price for ${selectedVariant.sku} -> ₹${payload.sellingPrice.toFixed(
          2
        )} (syncing to DB)`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Failed to update price"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <PackagePlus className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">
                Stock Inward &amp; Product Catalog
              </h2>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab("STOCK")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  tab === "STOCK"
                    ? "bg-amber-500 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Add Stock / Ledger
              </button>
              <button
                type="button"
                onClick={() => setTab("EDIT_PRICE")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  tab === "EDIT_PRICE"
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Edit Price / GST
              </button>
              <button
                type="button"
                onClick={() => setTab("NEW_PRODUCT")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  tab === "NEW_PRODUCT"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                + Add New Product / SKU
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {catalogQueue.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {catalogQueue.map((op) => (
              <div
                key={op.client_op_id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                  op.sync_status === "FAILED"
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-sky-200 bg-sky-50 text-sky-800"
                }`}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  {op.sync_status === "FAILED" ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  )}
                  <span>
                    {op.label} —{" "}
                    {op.sync_status === "FAILED"
                      ? `Failed: ${op.last_error || "Check values"}`
                      : op.sync_status === "SYNCING"
                      ? "Syncing to MySQL..."
                      : "Queued for MySQL"}
                  </span>
                </span>
                {op.sync_status === "FAILED" && (
                  <button
                    type="button"
                    onClick={() => void retryFailedCatalogOp(op.client_op_id)}
                    className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-rose-700"
                  >
                    Retry
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === "EDIT_PRICE" ? (
          <form
            onSubmit={handleEditPrice}
            className="mt-4 flex-1 space-y-4 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="text-xs font-bold uppercase tracking-wider text-sky-700">
              Edit Product Price &amp; GST Rate
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Filter Product / SKU
                </label>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Type SKU, name, barcode..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Select Product Variant
                </label>
                <select
                  value={selectedVariant?.id ?? ""}
                  onChange={(e) => setSelectedId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                >
                  {filteredVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} — {v.product_name} (SP: ₹{Number(v.selling_price).toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedVariant && (
              <>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                  Editing <strong className="text-slate-900">{selectedVariant.product_name}</strong>{" "}
                  (<span className="font-mono">{selectedVariant.sku}</span> • Stock:{" "}
                  <span className="font-mono font-semibold">
                    {selectedVariant.stock_qty} {selectedVariant.unit_type}
                  </span>
                  )
                  {selectedVariant.is_apparel_slab && (
                    <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                      Apparel Slab Active (&le;₹1000: 5%, &gt;₹1000: 12%)
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      MRP (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={editMrp}
                      onChange={(e) => setEditMrp(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Selling Price (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={editSellingPrice}
                      onChange={(e) => setEditSellingPrice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm font-bold text-amber-700 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Cost Price (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={editCostPrice}
                      onChange={(e) => setEditCostPrice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      GST Rate (%)
                    </label>
                    <select
                      value={editGstRate}
                      onChange={(e) => setEditGstRate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900"
                    >
                      <option value="0">0%</option>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                      <option value="28">28%</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-sky-700 disabled:opacity-40"
                  >
                    {submitting ? "Saving..." : "Save Updated Price"}
                  </button>
                </div>
              </>
            )}
          </form>
        ) : tab === "NEW_PRODUCT" ? (
          <form
            onSubmit={handleCreateProduct}
            className="mt-4 flex-1 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Create New Product &amp; Variant (Auto-assigns EAN-13 if Barcode is blank)
            </div>

            {newError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {newError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Department *
                </label>
                <select
                  value={newDeptId}
                  onChange={(e) => setNewDeptId(Number(e.target.value))}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g. Silk Sarees, Cookware"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  HSN Code *
                </label>
                <input
                  type="text"
                  required
                  value={newHsn}
                  onChange={(e) => setNewHsn(e.target.value)}
                  placeholder="e.g. 6205"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  placeholder="e.g. Pochampally Ikat Cotton Saree"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  SKU (Unique) *
                </label>
                <input
                  type="text"
                  required
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  placeholder="e.g. TEX-IKA-001"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs uppercase text-slate-900"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Barcode (blank = auto EAN-13)
                </label>
                <input
                  type="text"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  placeholder="Auto-generated"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  5-Digit PLU (Scale items)
                </label>
                <input
                  type="text"
                  maxLength={5}
                  value={newPlu}
                  onChange={(e) => setNewPlu(e.target.value)}
                  placeholder="Optional e.g. 10505"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Size</label>
                <input
                  type="text"
                  value={newSize}
                  onChange={(e) => setNewSize(e.target.value)}
                  placeholder="M / 1Kg / 5L"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Color</label>
                <input
                  type="text"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  placeholder="Blue / Gold"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-6">
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Unit</label>
                <select
                  value={newUnitType}
                  onChange={(e) =>
                    setNewUnitType(e.target.value as "PCS" | "KG" | "MTR")
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="PCS">PCS</option>
                  <option value="KG">KG</option>
                  <option value="MTR">MTR</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">MRP (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={newMrp}
                  onChange={(e) => setNewMrp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Selling Price (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={newSellingPrice}
                  onChange={(e) => setNewSellingPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-amber-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Cost Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newCostPrice}
                  onChange={(e) => setNewCostPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">GST %</label>
                <select
                  value={newGstRate}
                  onChange={(e) => setNewGstRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                >
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Opening Stock
                </label>
                <input
                  type="number"
                  step={newUnitType === "PCS" ? "1" : "0.001"}
                  min="0"
                  value={newOpeningStock}
                  onChange={(e) => setNewOpeningStock(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-emerald-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newTaxInclusive}
                    onChange={(e) => setNewTaxInclusive(e.target.checked)}
                    className="accent-amber-600"
                  />
                  Price is GST Inclusive
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newApparelSlab}
                    onChange={(e) => setNewApparelSlab(e.target.checked)}
                    className="accent-amber-600"
                  />
                  Apparel GST Slab (&le;₹1000: 5%, &gt;₹1000: 12%)
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                {submitting ? "Creating..." : "Create Product & Add Stock"}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 grid flex-1 gap-4 overflow-hidden lg:grid-cols-2">
            <div className="flex flex-col gap-3 overflow-hidden">
              <form
                onSubmit={handleAdjust}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
                  Input Stock / Adjustment
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Filter Product / SKU
                    </label>
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Type SKU, name, barcode..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Selected Variant
                    </label>
                    <select
                      value={selectedVariant?.id ?? ""}
                      onChange={(e) => setSelectedId(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                    >
                      {filteredVariants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.product_name} (Stock: {v.stock_qty}{" "}
                          {v.unit_type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Qty (+/-) ({selectedVariant?.unit_type || "PCS"})
                    </label>
                    <input
                      type="number"
                      step={selectedVariant?.unit_type === "PCS" ? "1" : "0.001"}
                      value={deltaQty}
                      onChange={(e) => setDeltaQty(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-emerald-700 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Reason
                    </label>
                    <select
                      value={reason}
                      onChange={(e) =>
                        setReason(e.target.value as "PURCHASE" | "ADJUSTMENT")
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="PURCHASE">PURCHASE (Inward)</option>
                      <option value="ADJUSTMENT">ADJUSTMENT (Audit)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      GRN / Reference
                    </label>
                    <input
                      type="text"
                      value={referenceId}
                      onChange={(e) => setReferenceId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  {selectedVariant && selectedVariant.id > 0 ? (
                    <a
                      href={`/api/catalog/variants/${selectedVariant.id}/label/?format=png`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-sky-600 hover:underline"
                    >
                      Download Barcode Label (PNG)
                    </a>
                  ) : selectedVariant ? (
                    <span className="text-[11px] font-medium text-sky-700">
                      Label ready once DB sync assigns ID
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={submitting || !selectedVariant}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    {submitting ? "Saving..." : "Update Stock"}
                  </button>
                </div>
              </form>

              <div className="flex-1 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-2.5 py-2">SKU / Item</th>
                      <th className="px-2.5 py-2 text-right">SP (₹)</th>
                      <th className="px-2.5 py-2 text-right">Current Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredVariants.map((v) => (
                      <tr
                        key={v.id}
                        onClick={() => setSelectedId(v.id)}
                        className={`cursor-pointer ${
                          selectedVariant?.id === v.id
                            ? "bg-emerald-50"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <td className="px-2.5 py-2">
                          <div className="font-semibold text-slate-900">
                            {v.product_name}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {v.sku} • {v.barcode}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-700">
                          {Number(v.selling_price).toFixed(2)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-amber-700">
                          {Number(v.stock_qty).toFixed(
                            v.unit_type === "PCS" ? 0 : 3
                          )}{" "}
                          {v.unit_type}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <div className="border-b border-slate-200 bg-white px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                Stock Ledger History (Latest 200)
              </div>
              <div className="flex-1 overflow-auto bg-white">
                {stockLedger.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    No stock movements recorded yet. Complete a sale or add inward
                    stock.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="px-2.5 py-2">Item</th>
                        <th className="px-2.5 py-2">Reason</th>
                        <th className="px-2.5 py-2 text-right">Change</th>
                        <th className="px-2.5 py-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {stockLedger.map((row) => (
                        <tr key={row.client_op_id || row.id}>
                          <td className="px-2.5 py-2">
                            <div className="font-semibold text-slate-900">
                              {row.product_name}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {row.sku} • {row.reference_id}
                            </div>
                            {row.sync_status && (
                              <div className="mt-0.5 flex items-center gap-1.5">
                                {row.sync_status === "FAILED" ? (
                                  <>
                                    <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 ring-1 ring-rose-200">
                                      Sync Failed
                                    </span>
                                    {row.client_op_id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void retryFailedCatalogOp(row.client_op_id!)
                                        }
                                        className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white"
                                      >
                                        Retry
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 ring-1 ring-sky-200">
                                    {row.sync_status === "SYNCING"
                                      ? "Syncing to DB..."
                                      : "Queued for DB"}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 ring-1 ring-slate-200">
                              {row.reason}
                            </span>
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono font-bold ${
                              Number(row.change_qty) >= 0
                                ? "text-emerald-600"
                                : "text-rose-600"
                            }`}
                          >
                            {Number(row.change_qty) >= 0 ? "+" : ""}
                            {Number(row.change_qty)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono text-slate-800">
                            {Number(row.balance_after)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {pendingConfirm && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
              <h3 className="text-base font-bold text-slate-900">
                {pendingConfirm.kind === "STOCK"
                  ? "Confirm Stock Update"
                  : pendingConfirm.kind === "EDIT_PRICE"
                  ? "Confirm Price & GST Update"
                  : "Confirm New Product & Opening Stock"}
              </h3>

              {pendingConfirm.kind === "EDIT_PRICE" && selectedVariant ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Product / SKU</span>
                    <span className="font-semibold text-slate-900">
                      {selectedVariant.product_name} ({selectedVariant.sku})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">MRP</span>
                    <span className="font-mono text-slate-800">
                      ₹{Number(selectedVariant.mrp).toFixed(2)} &rarr;{" "}
                      <strong className="text-slate-900">
                        ₹{pendingConfirm.mrp.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Selling Price</span>
                    <span className="font-mono text-slate-800">
                      ₹{Number(selectedVariant.selling_price).toFixed(2)} &rarr;{" "}
                      <strong className="text-amber-700">
                        ₹{pendingConfirm.sellingPrice.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cost Price / GST</span>
                    <span className="font-mono text-slate-800">
                      ₹{pendingConfirm.costPrice.toFixed(2)} /{" "}
                      {pendingConfirm.gstRate}%
                    </span>
                  </div>
                </div>
              ) : pendingConfirm.kind === "STOCK" && selectedVariant ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Product</span>
                    <span className="font-semibold text-slate-900">
                      {selectedVariant.product_name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">SKU</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedVariant.sku}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Current Stock</span>
                    <span className="font-mono text-slate-800">
                      {Number(selectedVariant.stock_qty).toFixed(
                        selectedVariant.unit_type === "PCS" ? 0 : 3
                      )}{" "}
                      {selectedVariant.unit_type}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Change ({reason})</span>
                    <span
                      className={`font-mono font-bold ${
                        pendingConfirm.qty >= 0
                          ? "text-emerald-600"
                          : "text-rose-600"
                      }`}
                    >
                      {pendingConfirm.qty >= 0
                        ? `+${pendingConfirm.qty}`
                        : pendingConfirm.qty}{" "}
                      {selectedVariant.unit_type}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="font-semibold text-slate-700">
                      New Balance
                    </span>
                    <span className="font-mono text-sm font-extrabold text-amber-700">
                      {(
                        Number(selectedVariant.stock_qty) + pendingConfirm.qty
                      ).toFixed(
                        selectedVariant.unit_type === "PCS" ? 0 : 3
                      )}{" "}
                      {selectedVariant.unit_type}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Reference</span>
                    <span className="font-mono text-slate-800">
                      {referenceId.trim() || "MANUAL-INWARD"}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Product Name</span>
                    <span className="font-semibold text-slate-900">
                      {newProductName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">SKU / HSN</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {newSku.toUpperCase()} / {newHsn}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Selling Price</span>
                    <span className="font-mono font-bold text-amber-700">
                      ₹{Number(newSellingPrice || 0).toFixed(2)} / {newUnitType}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="font-semibold text-slate-700">
                      Opening Stock
                    </span>
                    <span className="font-mono text-sm font-extrabold text-emerald-700">
                      +{Number(newOpeningStock || 0)} {newUnitType}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (pendingConfirm.kind === "STOCK") {
                      void executeAdjust(pendingConfirm.qty);
                    } else if (pendingConfirm.kind === "EDIT_PRICE") {
                      void executeEditPrice(pendingConfirm);
                    } else {
                      void executeCreateProduct();
                    }
                  }}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  {pendingConfirm.kind === "STOCK"
                    ? "Confirm & Update Stock"
                    : pendingConfirm.kind === "EDIT_PRICE"
                    ? "Confirm & Save Price"
                    : "Confirm & Create Product"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
