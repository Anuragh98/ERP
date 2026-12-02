import React, { useEffect, useRef, useState } from "react";
import { Scale, Usb, X } from "lucide-react";

import { usePosStore } from "../store/usePosStore";

export const WeightPromptModal: React.FC = () => {
  const {
    pendingWeightPrompt,
    scaleConnected,
    liveScaleWeightKg,
    scaleRawText,
    confirmWeightPrompt,
    closeWeightPrompt,
    connectSerialScale,
  } = usePosStore();

  const variant = pendingWeightPrompt?.variant;
  const isKg = variant?.unit_type === "KG";

  const [inputMode, setInputMode] = useState<"KG" | "G">("KG");
  const [rawQty, setRawQty] = useState<string>(() =>
    pendingWeightPrompt?.initialQuantity
      ? String(pendingWeightPrompt.initialQuantity)
      : scaleConnected && liveScaleWeightKg && liveScaleWeightKg > 0 && isKg
      ? liveScaleWeightKg.toFixed(3)
      : "1.000"
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [pendingWeightPrompt?.variant.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeWeightPrompt();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeWeightPrompt]);

  if (!pendingWeightPrompt || !variant) return null;

  const parsedNum = parseFloat(rawQty) || 0;
  const effectiveQty =
    isKg && inputMode === "G"
      ? Number((parsedNum / 1000).toFixed(3))
      : Number(parsedNum.toFixed(3));
  const estTotal = Number((effectiveQty * Number(variant.selling_price)).toFixed(2));

  const presets = isKg
    ? [
        { label: "100g", qtyKg: 0.1 },
        { label: "250g", qtyKg: 0.25 },
        { label: "500g", qtyKg: 0.5 },
        { label: "1 kg", qtyKg: 1.0 },
        { label: "2 kg", qtyKg: 2.0 },
        { label: "5 kg", qtyKg: 5.0 },
      ]
    : [
        { label: "0.5 m", qtyKg: 0.5 },
        { label: "1.0 m", qtyKg: 1.0 },
        { label: "1.5 m", qtyKg: 1.5 },
        { label: "2.0 m", qtyKg: 2.0 },
        { label: "3.0 m", qtyKg: 3.0 },
        { label: "6.2 m", qtyKg: 6.2 },
      ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveQty <= 0) return;
    confirmWeightPrompt(effectiveQty);
  };

  const applyLiveScale = () => {
    if (liveScaleWeightKg === null || liveScaleWeightKg <= 0) return;
    setInputMode("KG");
    setRawQty(liveScaleWeightKg.toFixed(3));
    inputRef.current?.focus();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isKg ? "Enter Weight (Counter Scale)" : "Enter Length (Meters)"}
              </h2>
              <p className="text-xs text-slate-500">
                {variant.product_name} • ₹{Number(variant.selling_price).toFixed(2)} /{" "}
                {variant.unit_type}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeWeightPrompt}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Live USB/Serial Weighing Scale Bar (for KG items) */}
        {isKg && (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Usb className="h-3.5 w-3.5 text-sky-600" />
                {scaleConnected ? "Live Scale Connected" : "USB / RS-232 Scale"}
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                {scaleConnected
                  ? liveScaleWeightKg !== null
                    ? `Reading: ${liveScaleWeightKg.toFixed(3)} KG (${scaleRawText})`
                    : "Waiting for reading from scale..."
                  : "Connect serial scale to read live weight"}
              </div>
            </div>
            {scaleConnected ? (
              <button
                type="button"
                disabled={!liveScaleWeightKg || liveScaleWeightKg <= 0}
                onClick={applyLiveScale}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-500"
              >
                Use Live Weight
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void connectSerialScale()}
                className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
              >
                Connect Scale
              </button>
            )}
          </div>
        )}

        {/* Weight Input + KG/G toggle */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="number"
              step={isKg && inputMode === "G" ? "1" : "0.001"}
              min="0.001"
              value={rawQty}
              onChange={(e) => setRawQty(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-right font-mono text-2xl font-extrabold text-amber-700 focus:border-amber-500 focus:bg-white focus:outline-none"
            />
            {isKg ? (
              <div className="flex rounded-xl border border-slate-300 bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    if (inputMode === "G") {
                      setRawQty((parsedNum / 1000).toFixed(3));
                      setInputMode("KG");
                    }
                  }}
                  className={`rounded-lg px-3 py-2 ${
                    inputMode === "KG"
                      ? "bg-amber-600 text-white shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  KG
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (inputMode === "KG") {
                      setRawQty(String(Math.round(parsedNum * 1000)));
                      setInputMode("G");
                    }
                  }}
                  className={`rounded-lg px-3 py-2 ${
                    inputMode === "G"
                      ? "bg-amber-600 text-white shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Grams
                </button>
              </div>
            ) : (
              <span className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 font-mono text-sm font-bold text-slate-700">
                MTR
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setInputMode("KG");
                  setRawQty(p.qtyKg.toFixed(3));
                  inputRef.current?.focus();
                }}
                className="rounded-lg border border-slate-300 bg-white py-1.5 font-mono text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:border-amber-300"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="text-slate-600">
            Bill Qty:{" "}
            <strong className="font-mono text-slate-900">
              {effectiveQty.toFixed(3)} {variant.unit_type}
            </strong>
          </span>
          <span className="font-mono text-base font-extrabold text-emerald-700">
            ₹{estTotal.toFixed(2)}
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={closeWeightPrompt}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel (Esc)
          </button>
          <button
            type="submit"
            disabled={effectiveQty <= 0}
            className="rounded-xl bg-amber-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:bg-slate-200 disabled:text-slate-500"
          >
            {pendingWeightPrompt.editIndex !== undefined
              ? "Update Weight (Enter)"
              : "Add to Bill (Enter)"}
          </button>
        </div>
      </form>
    </div>
  );
};
