import { create } from "zustand";

import type {
  CartItem,
  CatalogVariant,
  InvoiceDTO,
  OfflineQueuedInvoice,
  PaymentEntry,
} from "../types/pos";
import { posApi } from "../utils/api";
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
  offlineQueueCount: number;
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
  syncOfflineQueue: () => Promise<void>;
  setActiveModal: (modal: PosModalType) => void;
  showToast: (type: ToastMessage["type"], text: string) => void;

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

export const usePosStore = create<PosState>((set, get) => ({
  catalogVariants: [],
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  isSyncing: false,
  offlineQueueCount: 0,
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
    set({ toast: { type, text } });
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
      const cached = await offlineDb.loadCatalog();
      const queue = await offlineDb.getOfflineQueue();
      if (cached.length > 0) {
        set({
          catalogVariants: cached,
          offlineQueueCount: queue.length,
        });
      } else {
        set({ offlineQueueCount: queue.length });
      }
    } catch {
      // IndexedDB unavailable in restricted mode
    }

    await get().syncCatalogNow();
    await get().syncOfflineQueue();
  },

  syncCatalogNow: async () => {
    set({ isSyncing: true });
    try {
      const res = await posApi.syncCatalog();
      await offlineDb.saveCatalog(res.variants);
      set({
        catalogVariants: res.variants,
        lastSyncAt: res.synced_at,
        isOnline: true,
        isSyncing: false,
      });
    } catch {
      set({ isOnline: false, isSyncing: false });
    }
  },

  syncOfflineQueue: async () => {
    try {
      const queue = await offlineDb.getOfflineQueue();
      set({ offlineQueueCount: queue.length });
      if (queue.length === 0) return;

      let synced = 0;
      for (const entry of queue) {
        try {
          await posApi.checkout(entry.payload);
          await offlineDb.removeOfflineInvoice(entry.client_offline_id);
          synced += 1;
        } catch {
          break;
        }
      }
      const remaining = await offlineDb.getOfflineQueue();
      set({ offlineQueueCount: remaining.length, isOnline: true });
      if (synced > 0) {
        get().showToast("success", `Synced ${synced} offline queued invoice(s).`);
        await get().syncCatalogNow();
      }
    } catch {
      // ignore
    }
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
      counterId,
      customerName,
      customerPhone,
      billDiscountAmount,
      isInterstate,
      heldInvoiceId,
    } = get();

    const payload = {
      held_invoice_id: heldInvoiceId,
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

    try {
      const invoice = await posApi.checkout(payload);
      set({
        lastCompletedInvoice: invoice,
        activeModal: "RECEIPT",
        isOnline: true,
      });
      get().clearCart();
      void get().syncCatalogNow();
      return invoice;
    } catch (err) {
      const isNetworkFailure =
        err instanceof TypeError ||
        (err instanceof Error && /failed to fetch|network/i.test(err.message));

      if (!isNetworkFailure) {
        throw err;
      }

      // Offline Queue Fallback
      const clientOfflineId = `OFF-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)
        .toUpperCase()}`;
      const summary = computeBillSummary(cartItems, billDiscountAmount);
      const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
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
        created_at: new Date().toISOString(),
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
        change_due: Math.max(0, Number((totalPaid - summary.grandTotal).toFixed(2))),
        is_offline_queued: true,
      };

      const queued: OfflineQueuedInvoice = {
        client_offline_id: clientOfflineId,
        created_at: new Date().toISOString(),
        payload: {
          ...payload,
          client_offline_id: clientOfflineId,
        },
        preview_invoice: previewInvoice,
      };
      await offlineDb.enqueueOfflineInvoice(queued);
      const allQueued = await offlineDb.getOfflineQueue();
      set({
        isOnline: false,
        offlineQueueCount: allQueued.length,
        lastCompletedInvoice: previewInvoice,
        activeModal: "RECEIPT",
      });
      get().clearCart();
      get().showToast(
        "info",
        `Server unreachable — invoice ${clientOfflineId} queued offline.`
      );
      return previewInvoice;
    }
  },

  setLastCompletedInvoice: (lastCompletedInvoice) =>
    set({ lastCompletedInvoice }),
}));
