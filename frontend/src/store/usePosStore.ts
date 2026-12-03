import { create } from "zustand";

import type {
  CartItem,
  CatalogQueueEntry,
  CatalogVariant,
  InvoiceDTO,
  NewProductOpPayload,
  OfflineQueuedInvoice,
  PaymentEntry,
  PriceUpdateOpPayload,
  StockLedgerDTO,
} from "../types/pos";
import { ApiError, posApi } from "../utils/api";
import { playErrorBuzz, playSuccessBeep } from "../utils/audioFeedback";
import { parseEan13WeightBarcode } from "../utils/ean13WeightParser";
import { computeBillSummary, computeCartLine } from "../utils/gstCalc";
import { offlineDb } from "../utils/offlineDb";
import { webSerialScale } from "../utils/webSerialScale";

export type PosModalType =
  | null
  | "SEARCH"
  | "CAMERA"
  | "DISCOUNT"
  | "HELD"
  | "RETURN"
  | "PAYMENT"
  | "RECEIPT"
  | "REPORTS"
  | "ANALYTICS"
  | "HISTORY"
  | "INVENTORY";

interface ToastMessage {
  type: "success" | "error" | "info";
  text: string;
}

interface PosState {
  catalogVariants: CatalogVariant[];
  isOnline: boolean;
  isSyncing: boolean;
  isSyncingQueue: boolean;
  offlineQueue: OfflineQueuedInvoice[];
  catalogQueue: CatalogQueueEntry[];
  offlineQueueCount: number;
  failedQueueCount: number;
  recentInvoices: InvoiceDTO[];
  stockLedger: StockLedgerDTO[];
  lastSyncAt: string | null;
  lastLookupMs: number | null;

  cartItems: CartItem[];
  selectedIndex: number;
  counterId: string;
  customerName: string;
  customerPhone: string;
  billDiscountAmount: number;
  isInterstate: boolean;
  heldInvoiceId: number | null;

  activeModal: PosModalType;
  lastCompletedInvoice: InvoiceDTO | null;
  toast: ToastMessage | null;

  pendingWeightPrompt: {
    variant: CatalogVariant;
    editIndex?: number;
    initialQuantity?: number;
  } | null;
  scaleConnected: boolean;
  liveScaleWeightKg: number | null;
  scaleRawText: string;

  initStore: () => Promise<void>;
  syncCatalogNow: () => Promise<void>;
  syncCatalogQueue: (force?: boolean) => Promise<void>;
  syncOfflineQueue: (force?: boolean) => Promise<void>;
  retryFailedInvoice: (clientOfflineId: string) => Promise<void>;
  discardFailedInvoice: (clientOfflineId: string) => Promise<void>;
  retryFailedCatalogOp: (clientOpId: string) => Promise<void>;
  discardFailedCatalogOp: (clientOpId: string) => Promise<void>;
  queueStockAdjustment: (params: {
    variant: CatalogVariant;
    deltaQty: number;
    reason: "PURCHASE" | "ADJUSTMENT";
    referenceId: string;
  }) => Promise<StockLedgerDTO>;
  queueNewProduct: (
    params: Omit<NewProductOpPayload, "client_op_id"> & {
      departmentName: string;
      departmentCode: string;
    }
  ) => Promise<CatalogVariant>;
  queuePriceUpdate: (
    params: Omit<PriceUpdateOpPayload, "variant_id"> & { variant: CatalogVariant }
  ) => Promise<void>;
  refreshStockLedger: () => Promise<StockLedgerDTO[]>;
  refreshRecentInvoices: (params?: {
    q?: string;
    date?: string;
    status?: string;
  }) => Promise<InvoiceDTO[]>;
  setActiveModal: (modal: PosModalType) => void;
  showToast: (type: ToastMessage["type"], text: string) => void;
  clearToast: () => void;

  setCustomerDetails: (name: string, phone: string) => void;
  setIsInterstate: (interstate: boolean) => void;
  setCounterId: (counterId: string) => void;

  scanCode: (rawCode: string, options?: { loud?: boolean }) => Promise<void>;
  requestWeightOrAdd: (variant: CatalogVariant, quantityOverride?: number) => void;
  openWeightPromptForRow: (index: number) => void;
  confirmWeightPrompt: (qty: number) => void;
  closeWeightPrompt: () => void;
  connectSerialScale: () => Promise<void>;
  disconnectSerialScale: () => Promise<void>;
  addVariantToCart: (variant: CatalogVariant, quantity?: number) => void;
  updateQuantity: (index: number, quantity: number) => void;
  adjustSelectedQuantity: (delta: number) => void;
  removeItem: (index: number) => void;
  removeSelectedItem: () => void;
  setSelectedIndex: (index: number) => void;
  applyItemDiscount: (index: number, discountPercent: number) => void;
  setBillDiscountAmount: (amount: number) => void;
  clearCart: () => void;

  holdCurrentBill: () => Promise<void>;
  recallHeldBill: (held: InvoiceDTO) => void;
  completeCheckout: (payments: PaymentEntry[]) => Promise<InvoiceDTO>;
  setLastCompletedInvoice: (inv: InvoiceDTO | null) => void;
}

function rebuildLines(items: CartItem[], isInterstate: boolean): CartItem[] {
  return items.map((it) =>
    computeCartLine(
      it.variant,
      it.quantity,
      it.discountPercent,
      isInterstate,
      it.unitPrice
    )
  );
}

function adjustVariantsWithQueues(
  serverVariants: CatalogVariant[],
  catalogQueue: CatalogQueueEntry[],
  invoiceQueue: OfflineQueuedInvoice[]
): CatalogVariant[] {
  const byId = new Map<number, CatalogVariant>();
  for (const v of serverVariants) {
    byId.set(v.id, { ...v });
  }

  for (const op of catalogQueue) {
    if (op.sync_status === "FAILED") continue;
    if (op.kind === "NEW_PRODUCT") {
      const alreadyExists = Array.from(byId.values()).some(
        (v) => v.sku.toUpperCase() === op.preview_variant.sku.toUpperCase()
      );
      if (!alreadyExists && !byId.has(op.temp_variant_id)) {
        byId.set(op.temp_variant_id, { ...op.preview_variant });
      }
    } else if (op.kind === "PRICE_UPDATE") {
      const target = byId.get(op.payload.variant_id);
      if (target) {
        byId.set(target.id, {
          ...target,
          mrp: op.payload.mrp,
          selling_price: op.payload.selling_price,
          cost_price: op.payload.cost_price,
          gst_rate: op.payload.gst_rate,
        });
      }
    } else if (op.kind === "STOCK_ADJUST") {
      const target = byId.get(op.payload.variant_id);
      if (target) {
        byId.set(target.id, {
          ...target,
          stock_qty: Math.max(
            0,
            Number((target.stock_qty + op.payload.delta_qty).toFixed(3))
          ),
        });
      }
    }
  }

  for (const entry of invoiceQueue) {
    if (entry.sync_status === "FAILED") continue;
    for (const item of entry.payload.items) {
      const target = byId.get(item.variant_id);
      if (target) {
        byId.set(target.id, {
          ...target,
          stock_qty: Math.max(
            0,
            Number((target.stock_qty - item.quantity).toFixed(3))
          ),
        });
      }
    }
  }

  return Array.from(byId.values());
}

function countAllQueueItems(
  invoiceQueue: OfflineQueuedInvoice[],
  catalogQueue: CatalogQueueEntry[]
) {
  const total = invoiceQueue.length + catalogQueue.length;
  const failed =
    invoiceQueue.filter((q) => q.sync_status === "FAILED").length +
    catalogQueue.filter((q) => q.sync_status === "FAILED").length;
  return { total, failed };
}

let activeCatalogQueuePromise: Promise<void> | null = null;
let rerunCatalogQueueRequested = false;
let activeQueueSyncPromise: Promise<void> | null = null;
let rerunQueueRequested = false;
let activeToastTimer: number | null = null;

export const usePosStore = create<PosState>((set, get) => ({
  catalogVariants: [],
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  isSyncing: false,
  isSyncingQueue: false,
  offlineQueue: [],
  catalogQueue: [],
  offlineQueueCount: 0,
  failedQueueCount: 0,
  recentInvoices: [],
  stockLedger: [],
  lastSyncAt: null,
  lastLookupMs: null,

  cartItems: [],
  selectedIndex: -1,
  counterId: "CTR-01",
  customerName: "Walk-in Customer",
  customerPhone: "",
  billDiscountAmount: 0,
  isInterstate: false,
  heldInvoiceId: null,

  activeModal: null,
  lastCompletedInvoice: null,
  toast: null,
  pendingWeightPrompt: null,
  scaleConnected: false,
  liveScaleWeightKg: null,
  scaleRawText: "",

  showToast: (type, text) => {
    if (typeof window !== "undefined") {
      if (activeToastTimer !== null) {
        window.clearTimeout(activeToastTimer);
      }
      const durationMs = type === "error" ? 7000 : 4000;
      activeToastTimer = window.setTimeout(() => {
        activeToastTimer = null;
        set({ toast: null });
      }, durationMs);
    }
    set({ toast: { type, text } });
  },

  clearToast: () => {
    if (typeof window !== "undefined" && activeToastTimer !== null) {
      window.clearTimeout(activeToastTimer);
      activeToastTimer = null;
    }
    set({ toast: null });
  },

  setActiveModal: (modal) => set({ activeModal: modal }),

  setCustomerDetails: (customerName, customerPhone) =>
    set({ customerName, customerPhone }),

  setCounterId: (counterId) => set({ counterId }),

  setIsInterstate: (isInterstate) => {
    const updated = rebuildLines(get().cartItems, isInterstate);
    set({ isInterstate, cartItems: updated });
  },

  initStore: async () => {
    try {
      const [cachedCatalog, rawQueue, rawCatalogQueue, cachedInvoices, cachedLedger] =
        await Promise.all([
          offlineDb.loadCatalog(),
          offlineDb.getOfflineQueue(),
          offlineDb.getCatalogQueue(),
          offlineDb.loadRecentInvoices(),
          offlineDb.loadStockLedger(),
        ]);

      // Reset any SYNCING entries left behind by a browser refresh/close
      const recoveredQueue = rawQueue.map((entry) =>
        entry.sync_status === "SYNCING"
          ? {
              ...entry,
              sync_status: "PENDING" as const,
              next_retry_at: 0,
              preview_invoice: {
                ...entry.preview_invoice,
                sync_status: "PENDING" as const,
              },
            }
          : entry
      );
      for (const entry of recoveredQueue) {
        if (entry.sync_status === "PENDING") {
          await offlineDb.updateOfflineInvoice(entry.client_offline_id, {
            sync_status: "PENDING",
            next_retry_at: 0,
          });
        }
      }

      const recoveredCatalogQueue = rawCatalogQueue.map((entry) =>
        entry.sync_status === "SYNCING"
          ? { ...entry, sync_status: "PENDING" as const, next_retry_at: 0 }
          : entry
      );
      for (const entry of recoveredCatalogQueue) {
        if (entry.sync_status === "PENDING") {
          await offlineDb.updateCatalogOp(entry.client_op_id, {
            sync_status: "PENDING",
            next_retry_at: 0,
          });
        }
      }

      const counts = countAllQueueItems(recoveredQueue, recoveredCatalogQueue);
      set({
        catalogVariants:
          cachedCatalog.length > 0 ? cachedCatalog : get().catalogVariants,
        offlineQueue: recoveredQueue,
        catalogQueue: recoveredCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        recentInvoices: cachedInvoices,
        stockLedger: cachedLedger,
      });
    } catch {
      // IndexedDB unavailable in restricted mode
    }

    await get().syncCatalogQueue(true);
    await get().syncOfflineQueue(true);
    await get().syncCatalogNow();
    void get().refreshRecentInvoices();
  },

  syncCatalogNow: async () => {
    set({ isSyncing: true });
    try {
      const res = await posApi.syncCatalog();
      const effectiveVariants = adjustVariantsWithQueues(
        res.variants,
        get().catalogQueue,
        get().offlineQueue
      );
      await offlineDb.saveCatalog(effectiveVariants);
      set({
        catalogVariants: effectiveVariants,
        lastSyncAt: res.synced_at,
        isOnline: true,
        isSyncing: false,
      });
    } catch {
      set({ isOnline: false, isSyncing: false });
    }
  },

  refreshStockLedger: async () => {
    try {
      const serverEntries = await posApi.getStockLedger();
      const pendingCatalogOps = get().catalogQueue;
      const pendingLedgerMap = new Map(
        get()
          .stockLedger.filter((r) => r.client_op_id)
          .map((r) => [r.client_op_id!, r])
      );
      const pendingRows: StockLedgerDTO[] = [];
      for (const op of pendingCatalogOps) {
        if (op.kind !== "STOCK_ADJUST" && op.kind !== "NEW_PRODUCT") continue;
        const alreadyInServer = serverEntries.some((s) =>
          s.reference_id.includes(`[${op.client_op_id}]`)
        );
        if (alreadyInServer) continue;
        const existingLocal = pendingLedgerMap.get(op.client_op_id);
        if (existingLocal) {
          pendingRows.push({
            ...existingLocal,
            sync_status: op.sync_status,
            sync_error: op.last_error,
          });
        }
      }
      const merged = [...pendingRows, ...serverEntries].slice(0, 200);
      set({ stockLedger: merged, isOnline: true });
      await offlineDb.saveStockLedger(merged);
      return merged;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 0) {
        set({ isOnline: false });
      }
      throw err;
    }
  },

  queueStockAdjustment: async ({ variant, deltaQty, reason, referenceId }) => {
    const cleanQty =
      variant.unit_type === "PCS"
        ? Math.round(deltaQty)
        : Number(deltaQty.toFixed(3));
    if (cleanQty === 0) {
      throw new Error("Enter a non-zero stock quantity.");
    }
    const nextBalance = Number((variant.stock_qty + cleanQty).toFixed(3));
    if (nextBalance < 0) {
      throw new Error(
        `Insufficient stock for ${variant.sku} (${variant.product_name}): available ${variant.stock_qty}, requested ${-cleanQty}.`
      );
    }

    const opId = `STK-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const cleanRef = referenceId.trim() || "MANUAL-INWARD";
    const nowIso = new Date().toISOString();

    const entry: CatalogQueueEntry = {
      client_op_id: opId,
      created_at: nowIso,
      sync_status: "PENDING",
      retry_count: 0,
      next_retry_at: 0,
      kind: "STOCK_ADJUST",
      label: `${variant.sku} (${cleanQty > 0 ? `+${cleanQty}` : cleanQty})`,
      payload: {
        variant_id: variant.id,
        delta_qty: cleanQty,
        reason,
        reference_id: cleanRef,
        client_op_id: opId,
      },
    };

    const previewLedger: StockLedgerDTO = {
      id: -Date.now(),
      variant: variant.id,
      sku: variant.sku,
      product_name: variant.product_name,
      change_qty: cleanQty,
      balance_after: nextBalance,
      reason,
      reference_id: cleanRef,
      created_at: nowIso,
      sync_status: "PENDING",
      client_op_id: opId,
    };

    await offlineDb.enqueueCatalogOp(entry);
    await offlineDb.updateCachedVariantStocks([
      { variantId: variant.id, deltaQty: cleanQty },
    ]);

    const nextLedger = [previewLedger, ...get().stockLedger].slice(0, 200);
    await offlineDb.saveStockLedger(nextLedger);

    set((state) => {
      const nextCatalogQueue = [...state.catalogQueue, entry];
      const counts = countAllQueueItems(state.offlineQueue, nextCatalogQueue);
      return {
        catalogVariants: state.catalogVariants.map((v) =>
          v.id === variant.id ? { ...v, stock_qty: nextBalance } : v
        ),
        catalogQueue: nextCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        stockLedger: nextLedger,
      };
    });

    void get().syncCatalogQueue(true);
    return previewLedger;
  },

  queueNewProduct: async (params) => {
    const cleanSku = params.sku.trim().toUpperCase();
    const cleanName = params.product_name.trim();
    const cleanHsn = params.hsn_code.trim();
    if (!cleanName || !cleanSku || !cleanHsn) {
      throw new Error("Product Name, SKU, and HSN Code are required.");
    }
    const dupSku = get().catalogVariants.find(
      (v) => v.sku.toUpperCase() === cleanSku
    );
    if (dupSku) {
      throw new Error(`SKU '${cleanSku}' already exists (${dupSku.product_name}).`);
    }
    const cleanBarcode = (params.barcode || "").trim();
    if (cleanBarcode) {
      const dupBarcode = get().catalogVariants.find(
        (v) => v.barcode === cleanBarcode
      );
      if (dupBarcode) {
        throw new Error(
          `Barcode '${cleanBarcode}' already assigned to ${dupBarcode.sku}.`
        );
      }
    }
    const cleanPlu = (params.plu_code || "").trim();
    if (cleanPlu && (cleanPlu.length !== 5 || !/^\d{5}$/.test(cleanPlu))) {
      throw new Error("PLU code must be exactly 5 numeric digits.");
    }

    const opId = `NEW-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const tempId = -Date.now();
    const nowIso = new Date().toISOString();
    const previewBarcode = cleanBarcode || `PENDING-${cleanSku}`;

    const previewVariant: CatalogVariant = {
      id: tempId,
      product: tempId,
      product_id: tempId,
      product_name: cleanName,
      department_id: params.department_id,
      department_name: params.departmentName,
      department_code: params.departmentCode,
      category_name: params.category_name.trim() || "General",
      hsn_code: cleanHsn,
      tax_inclusive: params.tax_inclusive,
      is_apparel_slab: params.is_apparel_slab,
      sku: cleanSku,
      barcode: previewBarcode,
      plu_code: cleanPlu || null,
      size: (params.size || "").trim(),
      color: (params.color || "").trim(),
      unit_type: params.unit_type,
      mrp: params.mrp,
      selling_price: params.selling_price,
      cost_price: params.cost_price,
      gst_rate: params.gst_rate,
      stock_qty: params.opening_stock,
    };

    const payload: NewProductOpPayload = {
      department_id: params.department_id,
      category_name: params.category_name.trim() || "General",
      product_name: cleanName,
      hsn_code: cleanHsn,
      tax_inclusive: params.tax_inclusive,
      is_apparel_slab: params.is_apparel_slab,
      sku: cleanSku,
      barcode: cleanBarcode,
      plu_code: cleanPlu,
      size: (params.size || "").trim(),
      color: (params.color || "").trim(),
      unit_type: params.unit_type,
      mrp: params.mrp,
      selling_price: params.selling_price,
      cost_price: params.cost_price,
      gst_rate: params.gst_rate,
      opening_stock: params.opening_stock,
      client_op_id: opId,
    };

    const entry: CatalogQueueEntry = {
      client_op_id: opId,
      created_at: nowIso,
      sync_status: "PENDING",
      retry_count: 0,
      next_retry_at: 0,
      kind: "NEW_PRODUCT",
      label: `New SKU ${cleanSku} (${cleanName})`,
      temp_variant_id: tempId,
      payload,
      preview_variant: previewVariant,
    };

    await offlineDb.enqueueCatalogOp(entry);
    await offlineDb.upsertCachedVariant(previewVariant);

    let nextLedger = get().stockLedger;
    if (params.opening_stock > 0) {
      const openingRow: StockLedgerDTO = {
        id: -Date.now() - 1,
        variant: tempId,
        sku: cleanSku,
        product_name: cleanName,
        change_qty: params.opening_stock,
        balance_after: params.opening_stock,
        reason: "PURCHASE",
        reference_id: "OPENING-STOCK",
        created_at: nowIso,
        sync_status: "PENDING",
        client_op_id: opId,
      };
      nextLedger = [openingRow, ...nextLedger].slice(0, 200);
      await offlineDb.saveStockLedger(nextLedger);
    }

    set((state) => {
      const nextCatalogQueue = [...state.catalogQueue, entry];
      const counts = countAllQueueItems(state.offlineQueue, nextCatalogQueue);
      return {
        catalogVariants: [previewVariant, ...state.catalogVariants],
        catalogQueue: nextCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        stockLedger: nextLedger,
      };
    });

    void get().syncCatalogQueue(true);
    return previewVariant;
  },

  queuePriceUpdate: async ({ variant, mrp, selling_price, cost_price, gst_rate }) => {
    const opId = `PRC-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const entry: CatalogQueueEntry = {
      client_op_id: opId,
      created_at: new Date().toISOString(),
      sync_status: "PENDING",
      retry_count: 0,
      next_retry_at: 0,
      kind: "PRICE_UPDATE",
      label: `Price ${variant.sku} -> ₹${selling_price.toFixed(2)}`,
      payload: {
        variant_id: variant.id,
        mrp,
        selling_price,
        cost_price,
        gst_rate,
      },
    };

    await offlineDb.enqueueCatalogOp(entry);
    await offlineDb.updateCachedVariantFields(variant.id, {
      mrp,
      selling_price,
      cost_price,
      gst_rate,
    });

    set((state) => {
      const nextCatalogQueue = [...state.catalogQueue, entry];
      const counts = countAllQueueItems(state.offlineQueue, nextCatalogQueue);
      const nextVariants = state.catalogVariants.map((v) =>
        v.id === variant.id
          ? { ...v, mrp, selling_price, cost_price, gst_rate }
          : v
      );
      const nextCart = state.cartItems.map((it) =>
        it.variant.id === variant.id
          ? computeCartLine(
              { ...it.variant, mrp, selling_price, cost_price, gst_rate },
              it.quantity,
              it.discountPercent,
              state.isInterstate,
              selling_price
            )
          : it
      );
      return {
        catalogVariants: nextVariants,
        cartItems: nextCart,
        catalogQueue: nextCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
      };
    });

    void get().syncCatalogQueue(true);
  },

  syncCatalogQueue: async (force = false) => {
    if (activeCatalogQueuePromise) {
      if (force) rerunCatalogQueueRequested = true;
      return activeCatalogQueuePromise;
    }

    const runCatalogSync = async () => {
      set({ isSyncingQueue: true });
      let syncedCount = 0;
      try {
        const queue = await offlineDb.getCatalogQueue();
        set((state) => {
          const counts = countAllQueueItems(state.offlineQueue, queue);
          return {
            catalogQueue: queue,
            offlineQueueCount: counts.total,
            failedQueueCount: counts.failed,
          };
        });
        if (queue.length === 0) return;

        const now = Date.now();
        for (const entry of queue) {
          if (entry.sync_status === "FAILED") continue;
          if (!force && entry.next_retry_at && entry.next_retry_at > now) {
            continue;
          }

          await offlineDb.updateCatalogOp(entry.client_op_id, {
            sync_status: "SYNCING",
          });
          set((state) => ({
            catalogQueue: state.catalogQueue.map((q) =>
              q.client_op_id === entry.client_op_id
                ? { ...q, sync_status: "SYNCING" }
                : q
            ),
            stockLedger: state.stockLedger.map((r) =>
              r.client_op_id === entry.client_op_id
                ? { ...r, sync_status: "SYNCING" }
                : r
            ),
          }));

          try {
            if (entry.kind === "STOCK_ADJUST") {
              const latestOp =
                (await offlineDb.getCatalogQueue()).find(
                  (q) => q.client_op_id === entry.client_op_id
                ) ?? entry;
              if (latestOp.kind !== "STOCK_ADJUST") continue;
              const serverLedger = await posApi.adjustStock(latestOp.payload);
              await offlineDb.removeCatalogOp(entry.client_op_id);
              syncedCount += 1;

              set((state) => {
                const nextCatalogQueue = state.catalogQueue.filter(
                  (q) => q.client_op_id !== entry.client_op_id
                );
                const counts = countAllQueueItems(
                  state.offlineQueue,
                  nextCatalogQueue
                );
                const nextLedger = state.stockLedger.map((r) =>
                  r.client_op_id === entry.client_op_id ? serverLedger : r
                );
                void offlineDb.saveStockLedger(nextLedger);
                return {
                  isOnline: true,
                  catalogQueue: nextCatalogQueue,
                  offlineQueueCount: counts.total,
                  failedQueueCount: counts.failed,
                  stockLedger: nextLedger,
                };
              });
            } else if (entry.kind === "NEW_PRODUCT") {
              const serverVariant = await posApi.quickAddProduct(entry.payload);
              await offlineDb.replaceCachedTempVariant(
                entry.temp_variant_id,
                serverVariant
              );

              // Remap any pending catalog ops & offline invoices referencing temp_variant_id
              const remainingCatalogOps = await offlineDb.getCatalogQueue();
              for (const op of remainingCatalogOps) {
                if (op.client_op_id === entry.client_op_id) continue;
                if (
                  (op.kind === "STOCK_ADJUST" || op.kind === "PRICE_UPDATE") &&
                  op.payload.variant_id === entry.temp_variant_id
                ) {
                  await offlineDb.updateCatalogOp(op.client_op_id, {
                    payload: { ...op.payload, variant_id: serverVariant.id },
                  } as Partial<CatalogQueueEntry>);
                }
              }

              const pendingInvoices = await offlineDb.getOfflineQueue();
              for (const inv of pendingInvoices) {
                if (
                  inv.payload.items.some(
                    (it) => it.variant_id === entry.temp_variant_id
                  )
                ) {
                  await offlineDb.updateOfflineInvoice(inv.client_offline_id, {
                    payload: {
                      ...inv.payload,
                      items: inv.payload.items.map((it) =>
                        it.variant_id === entry.temp_variant_id
                          ? { ...it, variant_id: serverVariant.id }
                          : it
                      ),
                    },
                  });
                }
              }

              await offlineDb.removeCatalogOp(entry.client_op_id);
              syncedCount += 1;

              set((state) => {
                const nextCatalogQueue: CatalogQueueEntry[] = state.catalogQueue
                  .filter((q) => q.client_op_id !== entry.client_op_id)
                  .map((op): CatalogQueueEntry => {
                    if (
                      op.kind === "STOCK_ADJUST" &&
                      op.payload.variant_id === entry.temp_variant_id
                    ) {
                      return {
                        ...op,
                        payload: { ...op.payload, variant_id: serverVariant.id },
                      };
                    }
                    if (
                      op.kind === "PRICE_UPDATE" &&
                      op.payload.variant_id === entry.temp_variant_id
                    ) {
                      return {
                        ...op,
                        payload: { ...op.payload, variant_id: serverVariant.id },
                      };
                    }
                    return op;
                  });
                const nextOfflineQueue = state.offlineQueue.map((inv) => ({
                  ...inv,
                  payload: {
                    ...inv.payload,
                    items: inv.payload.items.map((it) =>
                      it.variant_id === entry.temp_variant_id
                        ? { ...it, variant_id: serverVariant.id }
                        : it
                    ),
                  },
                }));
                const counts = countAllQueueItems(
                  nextOfflineQueue,
                  nextCatalogQueue
                );
                const nextLedger = state.stockLedger.map((r) =>
                  r.client_op_id === entry.client_op_id ||
                  r.variant === entry.temp_variant_id
                    ? {
                        ...r,
                        variant: serverVariant.id,
                        sync_status:
                          r.client_op_id === entry.client_op_id
                            ? undefined
                            : r.sync_status,
                      }
                    : r
                );
                void offlineDb.saveStockLedger(nextLedger);
                return {
                  isOnline: true,
                  catalogQueue: nextCatalogQueue,
                  offlineQueue: nextOfflineQueue,
                  offlineQueueCount: counts.total,
                  failedQueueCount: counts.failed,
                  catalogVariants: state.catalogVariants.map((v) =>
                    v.id === entry.temp_variant_id
                      ? { ...serverVariant, stock_qty: v.stock_qty }
                      : v
                  ),
                  cartItems: state.cartItems.map((it) =>
                    it.variant.id === entry.temp_variant_id
                      ? { ...it, variant: serverVariant }
                      : it
                  ),
                  stockLedger: nextLedger,
                };
              });
            } else if (entry.kind === "PRICE_UPDATE") {
              const latestOp =
                (await offlineDb.getCatalogQueue()).find(
                  (q) => q.client_op_id === entry.client_op_id
                ) ?? entry;
              if (latestOp.kind !== "PRICE_UPDATE") continue;
              const { variant_id, ...body } = latestOp.payload;
              await posApi.updateVariantPrice(variant_id, body);
              await offlineDb.removeCatalogOp(entry.client_op_id);
              syncedCount += 1;

              set((state) => {
                const nextCatalogQueue = state.catalogQueue.filter(
                  (q) => q.client_op_id !== entry.client_op_id
                );
                const counts = countAllQueueItems(
                  state.offlineQueue,
                  nextCatalogQueue
                );
                return {
                  isOnline: true,
                  catalogQueue: nextCatalogQueue,
                  offlineQueueCount: counts.total,
                  failedQueueCount: counts.failed,
                };
              });
            }
          } catch (err) {
            const message =
              err instanceof Error ? err.message : "Database sync error";
            const isValidationConflict =
              err instanceof ApiError &&
              err.status >= 400 &&
              err.status < 500 &&
              err.status !== 408 &&
              err.status !== 429;

            if (isValidationConflict) {
              await offlineDb.updateCatalogOp(entry.client_op_id, {
                sync_status: "FAILED",
                last_error: message,
              });
              set((state) => {
                const nextCatalogQueue = state.catalogQueue.map((q) =>
                  q.client_op_id === entry.client_op_id
                    ? { ...q, sync_status: "FAILED" as const, last_error: message }
                    : q
                );
                const counts = countAllQueueItems(
                  state.offlineQueue,
                  nextCatalogQueue
                );
                return {
                  isOnline: true,
                  catalogQueue: nextCatalogQueue,
                  offlineQueueCount: counts.total,
                  failedQueueCount: counts.failed,
                  stockLedger: state.stockLedger.map((r) =>
                    r.client_op_id === entry.client_op_id
                      ? { ...r, sync_status: "FAILED", sync_error: message }
                      : r
                  ),
                };
              });
              get().showToast(
                "error",
                `${entry.label} failed to sync: ${message}`
              );
              continue;
            }

            const retryCount = (entry.retry_count ?? 0) + 1;
            const backoffMs = Math.min(
              30000,
              3000 * Math.pow(2, Math.min(retryCount - 1, 4))
            );
            const nextRetryAt = Date.now() + backoffMs;
            await offlineDb.updateCatalogOp(entry.client_op_id, {
              sync_status: "PENDING",
              retry_count: retryCount,
              last_error: message,
              next_retry_at: nextRetryAt,
            });
            set((state) => ({
              isOnline:
                err instanceof ApiError && err.status >= 500 ? true : false,
              catalogQueue: state.catalogQueue.map((q) =>
                q.client_op_id === entry.client_op_id
                  ? {
                      ...q,
                      sync_status: "PENDING",
                      retry_count: retryCount,
                      last_error: message,
                      next_retry_at: nextRetryAt,
                    }
                  : q
              ),
              stockLedger: state.stockLedger.map((r) =>
                r.client_op_id === entry.client_op_id
                  ? { ...r, sync_status: "PENDING", sync_error: message }
                  : r
              ),
            }));
            break;
          }
        }
      } finally {
        set({ isSyncingQueue: false });
      }

      if (syncedCount > 0) {
        void get().syncCatalogNow();
        void get().refreshStockLedger().catch(() => {});
      }
    };

    activeCatalogQueuePromise = (async () => {
      try {
        await runCatalogSync();
        while (rerunCatalogQueueRequested) {
          rerunCatalogQueueRequested = false;
          await runCatalogSync();
        }
      } finally {
        activeCatalogQueuePromise = null;
        rerunCatalogQueueRequested = false;
      }
    })();

    return activeCatalogQueuePromise;
  },

  retryFailedCatalogOp: async (clientOpId) => {
    await offlineDb.updateCatalogOp(clientOpId, {
      sync_status: "PENDING",
      last_error: undefined,
      next_retry_at: 0,
    });
    set((state) => {
      const nextCatalogQueue = state.catalogQueue.map((q) =>
        q.client_op_id === clientOpId
          ? {
              ...q,
              sync_status: "PENDING" as const,
              last_error: undefined,
              next_retry_at: 0,
            }
          : q
      );
      const counts = countAllQueueItems(state.offlineQueue, nextCatalogQueue);
      return {
        catalogQueue: nextCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        stockLedger: state.stockLedger.map((r) =>
          r.client_op_id === clientOpId
            ? { ...r, sync_status: "PENDING", sync_error: undefined }
            : r
        ),
      };
    });
    await get().syncCatalogQueue(true);
  },

  discardFailedCatalogOp: async (clientOpId) => {
    await offlineDb.removeCatalogOp(clientOpId);
    set((state) => {
      const nextCatalogQueue = state.catalogQueue.filter(
        (q) => q.client_op_id !== clientOpId
      );
      const counts = countAllQueueItems(state.offlineQueue, nextCatalogQueue);
      const nextLedger = state.stockLedger.filter(
        (r) => r.client_op_id !== clientOpId
      );
      void offlineDb.saveStockLedger(nextLedger);
      return {
        catalogQueue: nextCatalogQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        stockLedger: nextLedger,
      };
    });
    void get().syncCatalogNow();
  },

  refreshRecentInvoices: async (params) => {
    const isUnfiltered = !params?.q && !params?.date && !params?.status;
    try {
      const data = await posApi.listInvoices(params);
      set({ isOnline: true });
      if (isUnfiltered) {
        set({ recentInvoices: data });
        await offlineDb.saveRecentInvoices(data);
      }
      return data;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 0) {
        set({ isOnline: false });
      }
      throw err;
    }
  },

  syncOfflineQueue: async (force = false) => {
    if (activeQueueSyncPromise) {
      if (force) rerunQueueRequested = true;
      return activeQueueSyncPromise;
    }

    const runSync = async () => {
      // Always flush catalog/stock updates first so new SKUs & inward stock exist in MySQL before bills
      if (get().catalogQueue.some((q) => q.sync_status !== "FAILED")) {
        await get().syncCatalogQueue(force);
      }

      set({ isSyncingQueue: true });
      let syncedCount = 0;
      try {
        const queue = await offlineDb.getOfflineQueue();
        const countsInitial = countAllQueueItems(queue, get().catalogQueue);
        set({
          offlineQueue: queue,
          offlineQueueCount: countsInitial.total,
          failedQueueCount: countsInitial.failed,
        });
        if (queue.length === 0) return;

        const now = Date.now();
        for (const entry of queue) {
          if (entry.sync_status === "FAILED") continue;
          if (!force && entry.next_retry_at && entry.next_retry_at > now) {
            continue;
          }
          // Skip invoice temporarily if a new product it references is still failed or pending
          const latestEntry =
            (await offlineDb.getOfflineQueue()).find(
              (q) => q.client_offline_id === entry.client_offline_id
            ) ?? entry;
          if (latestEntry.payload.items.some((it) => it.variant_id < 0)) {
            continue;
          }

          await offlineDb.updateOfflineInvoice(entry.client_offline_id, {
            sync_status: "SYNCING",
          });
          set((state) => ({
            offlineQueue: state.offlineQueue.map((q) =>
              q.client_offline_id === entry.client_offline_id
                ? {
                    ...q,
                    sync_status: "SYNCING",
                    preview_invoice: {
                      ...q.preview_invoice,
                      sync_status: "SYNCING",
                    },
                  }
                : q
            ),
            lastCompletedInvoice:
              state.lastCompletedInvoice?.client_offline_id ===
              entry.client_offline_id
                ? {
                    ...state.lastCompletedInvoice,
                    sync_status: "SYNCING",
                  }
                : state.lastCompletedInvoice,
          }));

          try {
            const serverInvoice = await posApi.checkout(latestEntry.payload);
            await offlineDb.replaceOfflineInvoiceWithServer(
              entry.client_offline_id,
              serverInvoice
            );
            syncedCount += 1;

            set((state) => {
              const nextQueue = state.offlineQueue.filter(
                (q) => q.client_offline_id !== entry.client_offline_id
              );
              const nextRecent = [
                serverInvoice,
                ...state.recentInvoices.filter(
                  (inv) =>
                    inv.id !== serverInvoice.id &&
                    inv.client_offline_id !== entry.client_offline_id
                ),
              ].slice(0, 100);

              const counts = countAllQueueItems(nextQueue, state.catalogQueue);
              return {
                isOnline: true,
                offlineQueue: nextQueue,
                offlineQueueCount: counts.total,
                failedQueueCount: counts.failed,
                recentInvoices: nextRecent,
                lastCompletedInvoice:
                  state.lastCompletedInvoice?.client_offline_id ===
                  entry.client_offline_id
                    ? { ...serverInvoice, is_offline_queued: false }
                    : state.lastCompletedInvoice,
              };
            });
          } catch (err) {
            const message =
              err instanceof Error ? err.message : "Database sync error";
            const isValidationConflict =
              err instanceof ApiError &&
              err.status >= 400 &&
              err.status < 500 &&
              err.status !== 408 &&
              err.status !== 429;

            if (isValidationConflict) {
              await offlineDb.updateOfflineInvoice(entry.client_offline_id, {
                sync_status: "FAILED",
                last_error: message,
              });
              set((state) => {
                const nextQueue = state.offlineQueue.map((q) =>
                  q.client_offline_id === entry.client_offline_id
                    ? {
                        ...q,
                        sync_status: "FAILED" as const,
                        last_error: message,
                        preview_invoice: {
                          ...q.preview_invoice,
                          sync_status: "FAILED" as const,
                          sync_error: message,
                        },
                      }
                    : q
                );
                const counts = countAllQueueItems(nextQueue, state.catalogQueue);
                return {
                  isOnline: true,
                  offlineQueue: nextQueue,
                  offlineQueueCount: counts.total,
                  failedQueueCount: counts.failed,
                  lastCompletedInvoice:
                    state.lastCompletedInvoice?.client_offline_id ===
                    entry.client_offline_id
                      ? {
                          ...state.lastCompletedInvoice,
                          sync_status: "FAILED",
                          sync_error: message,
                        }
                      : state.lastCompletedInvoice,
                };
              });
              get().showToast(
                "error",
                `Bill ${entry.client_offline_id} needs attention: ${message}`
              );
              continue;
            }

            const retryCount = (entry.retry_count ?? 0) + 1;
            const backoffMs = Math.min(
              30000,
              3000 * Math.pow(2, Math.min(retryCount - 1, 4))
            );
            const nextRetryAt = Date.now() + backoffMs;
            await offlineDb.updateOfflineInvoice(entry.client_offline_id, {
              sync_status: "PENDING",
              retry_count: retryCount,
              last_error: message,
              next_retry_at: nextRetryAt,
            });
            set((state) => ({
              isOnline:
                err instanceof ApiError && err.status >= 500 ? true : false,
              offlineQueue: state.offlineQueue.map((q) =>
                q.client_offline_id === entry.client_offline_id
                  ? {
                      ...q,
                      sync_status: "PENDING",
                      retry_count: retryCount,
                      last_error: message,
                      next_retry_at: nextRetryAt,
                      preview_invoice: {
                        ...q.preview_invoice,
                        sync_status: "PENDING",
                        sync_error: message,
                      },
                    }
                  : q
              ),
              lastCompletedInvoice:
                state.lastCompletedInvoice?.client_offline_id ===
                entry.client_offline_id
                  ? {
                      ...state.lastCompletedInvoice,
                      sync_status: "PENDING",
                      sync_error: message,
                    }
                  : state.lastCompletedInvoice,
            }));
            break;
          }
        }
      } finally {
        set({ isSyncingQueue: false });
      }

      if (syncedCount > 0) {
        void get().syncCatalogNow();
      }
    };

    activeQueueSyncPromise = (async () => {
      try {
        await runSync();
        while (rerunQueueRequested) {
          rerunQueueRequested = false;
          await runSync();
        }
      } finally {
        activeQueueSyncPromise = null;
        rerunQueueRequested = false;
      }
    })();

    return activeQueueSyncPromise;
  },

  retryFailedInvoice: async (clientOfflineId) => {
    await offlineDb.updateOfflineInvoice(clientOfflineId, {
      sync_status: "PENDING",
      last_error: undefined,
      next_retry_at: 0,
    });
    set((state) => {
      const nextQueue = state.offlineQueue.map((q) =>
        q.client_offline_id === clientOfflineId
          ? {
              ...q,
              sync_status: "PENDING" as const,
              last_error: undefined,
              next_retry_at: 0,
              preview_invoice: {
                ...q.preview_invoice,
                sync_status: "PENDING" as const,
                sync_error: undefined,
              },
            }
          : q
      );
      const counts = countAllQueueItems(nextQueue, state.catalogQueue);
      return {
        offlineQueue: nextQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
      };
    });
    await get().syncOfflineQueue(true);
  },

  discardFailedInvoice: async (clientOfflineId) => {
    await offlineDb.removeOfflineInvoice(clientOfflineId);
    set((state) => {
      const nextQueue = state.offlineQueue.filter(
        (q) => q.client_offline_id !== clientOfflineId
      );
      const counts = countAllQueueItems(nextQueue, state.catalogQueue);
      return {
        offlineQueue: nextQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
      };
    });
    void get().syncCatalogNow();
  },

  scanCode: async (rawCode, options) => {
    const code = rawCode.trim();
    if (!code) return;

    const loud = Boolean(options?.loud);
    const start = performance.now();
    const weightParsed = parseEan13WeightBarcode(code, true);

    if (weightParsed) {
      let variant = offlineDb.findByPluFast(weightParsed.pluCode);
      if (!variant) {
        try {
          const remote = await posApi.lookupCode(code);
          variant = remote;
        } catch {
          variant = undefined;
        }
      }
      const elapsed = Number((performance.now() - start).toFixed(2));
      set({ lastLookupMs: elapsed });

      if (variant) {
        playSuccessBeep(loud);
        get().addVariantToCart(variant, weightParsed.weightKg);
        get().showToast(
          "success",
          `${variant.product_name} (${weightParsed.weightKg.toFixed(3)} KG) added`
        );
      } else {
        playErrorBuzz();
        get().showToast(
          "error",
          `PLU ${weightParsed.pluCode} not found for scale barcode ${code}`
        );
      }
      return;
    }

    let variant = offlineDb.findByCodeFast(code);
    if (!variant) {
      try {
        const remote = await posApi.lookupCode(code);
        variant = remote;
      } catch {
        variant = undefined;
      }
    }

    const elapsed = Number((performance.now() - start).toFixed(2));
    set({ lastLookupMs: elapsed });

    if (variant) {
      playSuccessBeep(loud);
      if (variant.unit_type === "KG" || variant.unit_type === "MTR") {
        get().requestWeightOrAdd(variant);
      } else {
        get().addVariantToCart(variant, 1);
        get().showToast("success", `${variant.product_name} added (${elapsed} ms)`);
      }
    } else {
      playErrorBuzz();
      get().showToast("error", `Barcode / SKU not found: ${code}`);
    }
  },

  requestWeightOrAdd: (variant, quantityOverride) => {
    const { scaleConnected, liveScaleWeightKg } = get();
    const autoScaleWeight =
      variant.unit_type === "KG" &&
      scaleConnected &&
      liveScaleWeightKg !== null &&
      liveScaleWeightKg > 0
        ? liveScaleWeightKg
        : undefined;
    const qty = quantityOverride ?? autoScaleWeight ?? 1;

    get().addVariantToCart(variant, qty);
    if (variant.unit_type === "KG" || variant.unit_type === "MTR") {
      get().showToast(
        "success",
        `${variant.product_name} (${qty.toFixed(3)} ${variant.unit_type}) added`
      );
    } else {
      get().showToast("success", `Added ${variant.product_name}`);
    }
  },

  openWeightPromptForRow: (index) => {
    const item = get().cartItems[index];
    if (!item) return;
    set({
      pendingWeightPrompt: {
        variant: item.variant,
        editIndex: index,
        initialQuantity: item.quantity,
      },
    });
  },

  confirmWeightPrompt: (qty) => {
    const prompt = get().pendingWeightPrompt;
    if (!prompt || qty <= 0) return;
    const cleanQty = Number(qty.toFixed(3));
    if (prompt.editIndex !== undefined) {
      get().updateQuantity(prompt.editIndex, cleanQty);
      get().showToast(
        "success",
        `Updated ${prompt.variant.product_name} to ${cleanQty.toFixed(3)} ${prompt.variant.unit_type}`
      );
    } else {
      get().addVariantToCart(prompt.variant, cleanQty);
      get().showToast(
        "success",
        `${prompt.variant.product_name} (${cleanQty.toFixed(3)} ${prompt.variant.unit_type}) added`
      );
    }
    set({ pendingWeightPrompt: null });
  },

  closeWeightPrompt: () => set({ pendingWeightPrompt: null }),

  connectSerialScale: async () => {
    if (!webSerialScale.isSupported()) {
      get().showToast(
        "error",
        "Web Serial API requires Chrome or Edge on desktop."
      );
      return;
    }
    try {
      await webSerialScale.connect(
        (reading) => {
          set({
            scaleConnected: true,
            liveScaleWeightKg: reading.weightKg,
            scaleRawText: reading.rawLine,
          });
        },
        (reason) => {
          set({
            scaleConnected: false,
            liveScaleWeightKg: null,
            scaleRawText: "",
          });
          if (reason) get().showToast("error", reason);
        }
      );
      set({ scaleConnected: true });
      get().showToast("success", "USB/Serial weighing scale connected.");
    } catch (err) {
      get().showToast(
        "error",
        err instanceof Error ? err.message : "Failed to connect serial scale"
      );
    }
  },

  disconnectSerialScale: async () => {
    await webSerialScale.disconnect();
    set({
      scaleConnected: false,
      liveScaleWeightKg: null,
      scaleRawText: "",
    });
    get().showToast("info", "Weighing scale disconnected.");
  },

  addVariantToCart: (variant, quantity = 1) => {
    const { cartItems, isInterstate } = get();
    const existingIdx = cartItems.findIndex(
      (item) => item.variant.id === variant.id
    );

    if (existingIdx >= 0 && variant.unit_type !== "KG") {
      const target = cartItems[existingIdx];
      const nextQty = Number((target.quantity + quantity).toFixed(3));
      const updatedLine = computeCartLine(
        target.variant,
        nextQty,
        target.discountPercent,
        isInterstate,
        target.unitPrice
      );
      const nextItems = [...cartItems];
      nextItems[existingIdx] = updatedLine;
      set({ cartItems: nextItems, selectedIndex: existingIdx });
      return;
    }

    // For weighted items or new rows, append or increment if exact same KG item
    if (existingIdx >= 0 && variant.unit_type === "KG") {
      const target = cartItems[existingIdx];
      const nextQty = Number((target.quantity + quantity).toFixed(3));
      const updatedLine = computeCartLine(
        target.variant,
        nextQty,
        target.discountPercent,
        isInterstate,
        target.unitPrice
      );
      const nextItems = [...cartItems];
      nextItems[existingIdx] = updatedLine;
      set({ cartItems: nextItems, selectedIndex: existingIdx });
      return;
    }

    const newLine = computeCartLine(variant, quantity, 0, isInterstate);
    const nextItems = [...cartItems, newLine];
    set({ cartItems: nextItems, selectedIndex: nextItems.length - 1 });
  },

  updateQuantity: (index, quantity) => {
    const { cartItems, isInterstate } = get();
    if (index < 0 || index >= cartItems.length) return;
    if (quantity <= 0) {
      get().removeItem(index);
      return;
    }
    const target = cartItems[index];
    const cleanQty =
      target.variant.unit_type === "PCS"
        ? Math.max(1, Math.round(quantity))
        : Number(quantity.toFixed(3));
    const nextItems = [...cartItems];
    nextItems[index] = computeCartLine(
      target.variant,
      cleanQty,
      target.discountPercent,
      isInterstate,
      target.unitPrice
    );
    set({ cartItems: nextItems });
  },

  adjustSelectedQuantity: (delta) => {
    const { selectedIndex, cartItems } = get();
    if (selectedIndex < 0 || selectedIndex >= cartItems.length) return;
    const item = cartItems[selectedIndex];
    const step = item.variant.unit_type === "KG" ? delta * 0.25 : delta;
    get().updateQuantity(selectedIndex, Number((item.quantity + step).toFixed(3)));
  },

  removeItem: (index) => {
    const { cartItems, selectedIndex } = get();
    if (index < 0 || index >= cartItems.length) return;
    const nextItems = cartItems.filter((_, idx) => idx !== index);
    const nextSel =
      nextItems.length === 0
        ? -1
        : Math.min(selectedIndex, nextItems.length - 1);
    set({ cartItems: nextItems, selectedIndex: nextSel });
  },

  removeSelectedItem: () => {
    const { selectedIndex } = get();
    if (selectedIndex >= 0) {
      get().removeItem(selectedIndex);
    }
  },

  setSelectedIndex: (selectedIndex) => set({ selectedIndex }),

  applyItemDiscount: (index, discountPercent) => {
    const { cartItems, isInterstate } = get();
    if (index < 0 || index >= cartItems.length) return;
    const target = cartItems[index];
    const nextItems = [...cartItems];
    nextItems[index] = computeCartLine(
      target.variant,
      target.quantity,
      discountPercent,
      isInterstate,
      target.unitPrice
    );
    set({ cartItems: nextItems });
  },

  setBillDiscountAmount: (billDiscountAmount) =>
    set({ billDiscountAmount: Math.max(0, billDiscountAmount) }),

  clearCart: () =>
    set({
      cartItems: [],
      selectedIndex: -1,
      customerName: "Walk-in Customer",
      customerPhone: "",
      billDiscountAmount: 0,
      heldInvoiceId: null,
    }),

  holdCurrentBill: async () => {
    const {
      cartItems,
      counterId,
      customerName,
      customerPhone,
      billDiscountAmount,
      isInterstate,
    } = get();
    if (cartItems.length === 0) {
      get().showToast("error", "Cannot hold an empty cart.");
      return;
    }

    try {
      const held = await posApi.holdBill({
        counter_id: counterId,
        customer_name: customerName || "Held Customer",
        customer_phone: customerPhone,
        bill_discount_amount: billDiscountAmount,
        is_interstate: isInterstate,
        items: cartItems.map((it) => ({
          variant_id: it.variant.id,
          quantity: it.quantity,
          unit_price: it.unitPrice,
          discount_percent: it.discountPercent,
        })),
      });
      get().clearCart();
      get().showToast("info", `Bill parked as ${held.invoice_number} (F7 to recall)`);
    } catch (err) {
      get().showToast(
        "error",
        err instanceof Error ? err.message : "Failed to hold bill"
      );
    }
  },

  recallHeldBill: (held) => {
    const variantsById = new Map(
      get().catalogVariants.map((v) => [v.id, v])
    );
    const items: CartItem[] = [];
    for (const item of held.items) {
      const variant = variantsById.get(item.variant) || {
        id: item.variant,
        product: 0,
        product_id: 0,
        product_name: item.product_name,
        department_id: 0,
        department_name: "",
        department_code: "",
        category_name: "",
        hsn_code: item.hsn_code,
        tax_inclusive: true,
        is_apparel_slab: false,
        sku: item.sku,
        barcode: item.barcode,
        plu_code: null,
        size: item.size,
        color: item.color,
        unit_type: item.unit_type,
        mrp: item.unit_price,
        selling_price: item.unit_price,
        cost_price: 0,
        gst_rate: item.cgst_rate + item.sgst_rate + item.igst_rate,
        stock_qty: 1,
      };
      items.push(
        computeCartLine(
          variant,
          Number(item.quantity),
          Number(item.discount_percent),
          held.is_interstate,
          Number(item.unit_price)
        )
      );
    }

    set({
      cartItems: items,
      selectedIndex: items.length > 0 ? 0 : -1,
      customerName: held.customer_name,
      customerPhone: held.customer_phone,
      isInterstate: held.is_interstate,
      heldInvoiceId: held.id,
      activeModal: null,
    });
    get().showToast("info", `Recalled held bill ${held.invoice_number}`);
  },

  completeCheckout: async (payments) => {
    const {
      cartItems,
      catalogVariants,
      counterId,
      customerName,
      customerPhone,
      billDiscountAmount,
      isInterstate,
      heldInvoiceId,
    } = get();

    // Pre-validate stock and credit note inputs before queuing so invalid bills fail fast
    const variantsById = new Map(catalogVariants.map((v) => [v.id, v]));
    const requestedByVariant = new Map<number, number>();
    for (const it of cartItems) {
      requestedByVariant.set(
        it.variant.id,
        (requestedByVariant.get(it.variant.id) ?? 0) + it.quantity
      );
    }
    for (const [vid, reqQty] of requestedByVariant.entries()) {
      const variant =
        variantsById.get(vid) ??
        cartItems.find((c) => c.variant.id === vid)?.variant;
      if (variant && variant.stock_qty < reqQty - 0.0001) {
        throw new Error(
          `Insufficient stock for ${variant.product_name} (${variant.sku}): available ${variant.stock_qty}, requested ${reqQty}.`
        );
      }
    }
    for (const p of payments) {
      if (p.mode === "CREDIT_NOTE" && !(p.reference_number || "").trim()) {
        throw new Error("Credit note barcode/code is required.");
      }
    }

    const clientOfflineId = `POS-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 7)
      .toUpperCase()}`;

    const payload = {
      held_invoice_id: heldInvoiceId,
      client_offline_id: clientOfflineId,
      counter_id: counterId,
      customer_name: customerName || "Walk-in Customer",
      customer_phone: customerPhone,
      bill_discount_amount: billDiscountAmount,
      is_interstate: isInterstate,
      items: cartItems.map((it) => ({
        variant_id: it.variant.id,
        quantity: it.quantity,
        unit_price: it.unitPrice,
        discount_percent: it.discountPercent,
      })),
      payments,
    };

    const summary = computeBillSummary(cartItems, billDiscountAmount);
    const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
    const createdAtIso = new Date().toISOString();
    const previewInvoice: InvoiceDTO = {
      id: -Date.now(),
      invoice_number: clientOfflineId,
      counter_id: counterId,
      customer_name: customerName || "Walk-in Customer",
      customer_phone: customerPhone,
      subtotal: summary.subtotal,
      total_cgst: summary.totalCgst,
      total_sgst: summary.totalSgst,
      total_igst: summary.totalIgst,
      discount_amount: summary.discountAmount,
      round_off: summary.roundOff,
      grand_total: summary.grandTotal,
      status: "PAID",
      is_interstate: isInterstate,
      client_offline_id: clientOfflineId,
      created_at: createdAtIso,
      items: cartItems.map((it, idx) => ({
        id: idx + 1,
        variant: it.variant.id,
        sku: it.variant.sku,
        barcode: it.variant.barcode,
        product_name: it.variant.product_name,
        hsn_code: it.variant.hsn_code,
        unit_type: it.variant.unit_type,
        size: it.variant.size,
        color: it.variant.color,
        quantity: it.quantity,
        unit_price: it.unitPrice,
        discount_percent: it.discountPercent,
        taxable_value: it.taxableValue,
        cgst_rate: it.cgstRate,
        cgst_amount: it.cgstAmount,
        sgst_rate: it.sgstRate,
        sgst_amount: it.sgstAmount,
        igst_rate: it.igstRate,
        igst_amount: it.igstAmount,
        line_total: it.lineTotal,
        returned_qty: 0,
      })),
      payments,
      change_due: Math.max(
        0,
        Number((totalPaid - summary.grandTotal).toFixed(2))
      ),
      is_offline_queued: true,
      sync_status: "PENDING",
    };

    const queued: OfflineQueuedInvoice = {
      client_offline_id: clientOfflineId,
      created_at: createdAtIso,
      sync_status: "PENDING",
      retry_count: 0,
      next_retry_at: 0,
      payload,
      preview_invoice: previewInvoice,
    };

    // Write-ahead durability: persist to IndexedDB queue before updating UI
    await offlineDb.enqueueOfflineInvoice(queued);

    const stockDeltas = Array.from(requestedByVariant.entries()).map(
      ([variantId, qty]) => ({ variantId, deltaQty: -qty })
    );
    await offlineDb.updateCachedVariantStocks(stockDeltas);

    set((state) => {
      const nextQueue = [...state.offlineQueue, queued];
      const nextVariants = state.catalogVariants.map((v) => {
        const deducted = requestedByVariant.get(v.id);
        if (!deducted) return v;
        return {
          ...v,
          stock_qty: Math.max(0, Number((v.stock_qty - deducted).toFixed(3))),
        };
      });
      const counts = countAllQueueItems(nextQueue, state.catalogQueue);
      return {
        catalogVariants: nextVariants,
        offlineQueue: nextQueue,
        offlineQueueCount: counts.total,
        failedQueueCount: counts.failed,
        lastCompletedInvoice: previewInvoice,
        activeModal: "RECEIPT",
      };
    });

    get().clearCart();

    // Flush to MySQL immediately in background without blocking the UI
    void get().syncOfflineQueue(true);
    return previewInvoice;
  },

  setLastCompletedInvoice: (lastCompletedInvoice) =>
    set({ lastCompletedInvoice }),
}));
