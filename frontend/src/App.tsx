import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Barcode,
  Camera,
  CloudOff,
  FileText,
  PackagePlus,
  RefreshCw,
  Scale,
  Search,
  Wifi,
  X,
} from "lucide-react";

import { AnalyticsModal } from "./components/AnalyticsModal";
import { BillingGrid } from "./components/BillingGrid";
import { CameraScanner } from "./components/CameraScanner";
import {
  PastBillsModal,
  StockInwardModal,
} from "./components/HistoryAndStockModals";
import { PaymentModal } from "./components/PaymentModal";
import {
  DiscountModal,
  HeldBillsModal,
  ProductSearchModal,
  ReportsModal,
  ReturnLookupModal,
} from "./components/PosModals";
import { Receipt80mm } from "./components/Receipt80mm";
import { SummaryPanel } from "./components/SummaryPanel";
import { WeightPromptModal } from "./components/WeightPromptModal";
import { useBarcodeScanner } from "./hooks/useBarcodeScanner";
import { usePosStore } from "./store/usePosStore";
import { unlockAudio } from "./utils/audioFeedback";

export function App() {
  const {
    catalogVariants,
    isOnline,
    isSyncing,
    isSyncingQueue,
    offlineQueueCount,
    failedQueueCount,
    lastLookupMs,
    cartItems,
    selectedIndex,
    activeModal,
    toast,
    counterId,
    pendingWeightPrompt,
    scaleConnected,
    liveScaleWeightKg,
    initStore,
    syncCatalogNow,
    syncCatalogQueue,
    syncOfflineQueue,
    scanCode,
    clearToast,
    setActiveModal,
    setSelectedIndex,
    adjustSelectedQuantity,
    removeSelectedItem,
    holdCurrentBill,
    connectSerialScale,
    disconnectSerialScale,
  } = usePosStore();

  const [manualCode, setManualCode] = useState("");
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void initStore();
    const onOnline = () => {
      void (async () => {
        await syncCatalogQueue(true);
        await syncOfflineQueue(true);
      })();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [initStore, syncCatalogQueue, syncOfflineQueue]);

  // Automatic background queue flush every 8s while queued items exist
  useEffect(() => {
    if (offlineQueueCount === 0) return;
    const timer = window.setInterval(() => {
      void (async () => {
        await syncCatalogQueue();
        await syncOfflineQueue();
      })();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [offlineQueueCount, syncCatalogQueue, syncOfflineQueue]);

  // Warn before closing tab if any bills have not yet committed to MySQL
  useEffect(() => {
    if (offlineQueueCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [offlineQueueCount]);

  // Global HID Barcode Scanner (<35ms burst listener)
  useBarcodeScanner({
    enabled:
      (activeModal === null || activeModal === "CAMERA") &&
      pendingWeightPrompt === null,
    onScan: (code) => {
      setManualCode("");
      void scanCode(code);
    },
  });

  // Global Keyboard Shortcuts (F1..F12, Up/Down, Delete, +/-)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeModal !== null) {
        e.preventDefault();
        setActiveModal(null);
        return;
      }

      if (e.key === "F1") {
        e.preventDefault();
        setActiveModal(null);
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
        return;
      }
      if (e.key === "F2") {
        e.preventDefault();
        setActiveModal("SEARCH");
        return;
      }
      if (e.key === "F3") {
        e.preventDefault();
        unlockAudio();
        setActiveModal(activeModal === "CAMERA" ? null : "CAMERA");
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (cartItems.length > 0) setActiveModal("DISCOUNT");
        return;
      }
      if (e.key === "F6") {
        e.preventDefault();
        if (cartItems.length > 0) void holdCurrentBill();
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        setActiveModal("HELD");
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        setActiveModal("RETURN");
        return;
      }
      if (e.key === "F12") {
        e.preventDefault();
        if (cartItems.length > 0) setActiveModal("PAYMENT");
        return;
      }

      if (
        (activeModal !== null && activeModal !== "CAMERA") ||
        pendingWeightPrompt !== null
      )
        return;

      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (e.key === "ArrowDown" && cartItems.length > 0) {
        e.preventDefault();
        setSelectedIndex(
          selectedIndex < cartItems.length - 1 ? selectedIndex + 1 : 0
        );
      } else if (e.key === "ArrowUp" && cartItems.length > 0) {
        e.preventDefault();
        setSelectedIndex(
          selectedIndex > 0 ? selectedIndex - 1 : cartItems.length - 1
        );
      } else if (e.key === "Delete" && !inInput && selectedIndex >= 0) {
        e.preventDefault();
        removeSelectedItem();
      } else if ((e.key === "+" || e.key === "=") && !inInput) {
        e.preventDefault();
        adjustSelectedQuantity(1);
      } else if (e.key === "-" && !inInput) {
        e.preventDefault();
        adjustSelectedQuantity(-1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    cartItems.length,
    selectedIndex,
    setActiveModal,
    setSelectedIndex,
    adjustSelectedQuantity,
    removeSelectedItem,
    holdCurrentBill,
  ]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const code = manualCode.trim();
    setManualCode("");
    void scanCode(code);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900 lg:h-screen lg:overflow-hidden">
      {/* Top Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 font-black text-white shadow-sm">
            R
          </div>
          <div>
            <h1 className="text-sm font-extrabold tracking-wide text-slate-900">
              RETAIL POS{" "}
              <span className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-700 ring-1 ring-amber-200">
                {counterId}
              </span>
            </h1>
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <span>Catalog: {catalogVariants.length} SKUs cached</span>
              {lastLookupMs !== null && (
                <span className="font-mono font-semibold text-emerald-600">
                  • Lookup {lastLookupMs}ms
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Manual Barcode Input (F1) + Quick Actions */}
        <form
          onSubmit={handleManualSubmit}
          className="flex flex-1 max-w-xl items-center gap-2"
        >
          <div className="relative flex-1">
            <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-amber-600" />
            <input
              ref={barcodeInputRef}
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Scan barcode / SKU / 20-29 scale EAN-13 (F1)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 font-mono text-sm text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setActiveModal("SEARCH")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Search className="h-4 w-4 text-amber-600" />
            Search (F2)
          </button>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              setActiveModal(activeModal === "CAMERA" ? null : "CAMERA");
            }}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              activeModal === "CAMERA"
                ? "border-amber-400 bg-amber-50 text-amber-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Camera className="h-4 w-4 text-sky-600" />
            Cam (F3)
          </button>
        </form>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveModal("HISTORY")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-amber-600" />
            Past Bills
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("INVENTORY")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <PackagePlus className="h-4 w-4 text-sky-600" />
            Stock Inward
          </button>

          <button
            type="button"
            onClick={() =>
              void (scaleConnected
                ? disconnectSerialScale()
                : connectSerialScale())
            }
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              scaleConnected
                ? "border-sky-300 bg-sky-50 text-sky-700"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            title="Connect or disconnect USB/RS-232 weighing scale (Web Serial)"
          >
            <Scale className="h-4 w-4 text-sky-600" />
            <span>
              {scaleConnected
                ? liveScaleWeightKg !== null
                  ? `${liveScaleWeightKg.toFixed(3)} kg`
                  : "Scale Ready"
                : "Scale"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("REPORTS")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <BarChart3 className="h-4 w-4 text-emerald-600" />
            GST Reports
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("ANALYTICS")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Activity className="h-4 w-4 text-indigo-600" />
            Analytics
          </button>

          <button
            type="button"
            onClick={() => {
              void (async () => {
                await syncCatalogQueue(true);
                await syncOfflineQueue(true);
                await syncCatalogNow();
              })();
            }}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              failedQueueCount > 0
                ? "border-rose-300 bg-rose-50 text-rose-700"
                : isOnline
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-300 bg-amber-50 text-amber-800"
            }`}
            title="Sync catalog & queued bills to MySQL"
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <CloudOff className="h-3.5 w-3.5" />
            )}
            <span>{isOnline ? "Online" : "Offline"}</span>
            {offlineQueueCount > failedQueueCount && (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {offlineQueueCount - failedQueueCount}{" "}
                {isSyncingQueue ? "syncing" : "queued"}
              </span>
            )}
            {failedQueueCount > 0 && (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {failedQueueCount} failed
              </span>
            )}
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                isSyncing || isSyncingQueue ? "animate-spin" : ""
              }`}
            />
          </button>
        </div>
      </header>

      {/* Toast Notification Bar */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-1.5 text-xs font-semibold ${
            toast.type === "error"
              ? "border-b border-rose-200 bg-rose-50 text-rose-700"
              : toast.type === "info"
              ? "border-b border-sky-200 bg-sky-50 text-sky-700"
              : "border-b border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={clearToast}
            className="rounded p-0.5 opacity-70 transition hover:bg-black/5 hover:opacity-100"
            title="Dismiss notification"
            aria-label="Close notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Billing Workspace */}
      <main className="flex min-h-0 flex-1 flex-col gap-3 p-3 lg:flex-row lg:overflow-hidden">
        {activeModal === "CAMERA" && <CameraScanner />}
        <BillingGrid />
        <SummaryPanel />
      </main>

      {/* Keyboard Shortcut Footer */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-1.5 text-[11px] text-slate-600">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span><kbd className="font-mono font-semibold text-amber-700">F1</kbd> Barcode</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F2</kbd> Search</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F3</kbd> Camera</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F4</kbd> Discount</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F6</kbd> Hold</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F7</kbd> Recall</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F8</kbd> Return</span>
          <span><kbd className="font-mono font-semibold text-amber-700">F12</kbd> Checkout</span>
          <span><kbd className="font-mono font-semibold text-amber-700">↑/↓</kbd> Row</span>
          <span><kbd className="font-mono font-semibold text-amber-700">+/-</kbd> Qty</span>
          <span><kbd className="font-mono font-semibold text-amber-700">Del</kbd> Remove</span>
        </div>
        <div className="font-mono text-slate-500">
          Indian GST Apparel Slab (&le;₹1000: 5% | &gt;₹1000: 12%)
        </div>
      </footer>

      {/* Active Modals */}
      {activeModal === "SEARCH" && <ProductSearchModal />}
      {activeModal === "DISCOUNT" && <DiscountModal />}
      {activeModal === "HELD" && <HeldBillsModal />}
      {activeModal === "RETURN" && <ReturnLookupModal />}
      {activeModal === "PAYMENT" && <PaymentModal />}
      {activeModal === "RECEIPT" && <Receipt80mm />}
      {activeModal === "REPORTS" && <ReportsModal />}
      {activeModal === "ANALYTICS" && <AnalyticsModal />}
      {activeModal === "HISTORY" && <PastBillsModal />}
      {activeModal === "INVENTORY" && <StockInwardModal />}
      {pendingWeightPrompt && <WeightPromptModal />}
    </div>
  );
}

export default App;
