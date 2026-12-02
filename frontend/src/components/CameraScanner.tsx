import React, { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Camera, RefreshCw, Volume2, X } from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import { playSuccessBeep, unlockAudio } from "../utils/audioFeedback";

export const CameraScanner: React.FC = () => {
  const { setActiveModal, scanCode } = usePosStore();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const [error, setError] = useState<string | null>(null);
  const [lastDetected, setLastDetected] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment"
  );
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");

  useEffect(() => {
    unlockAudio();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();

    async function startCamera() {
      setError(null);
      controlsRef.current?.stop();
      controlsRef.current = null;

      try {
        if (!videoRef.current) return;

        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId } }
          : {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        const controls = await reader.decodeFromConstraints(
          { video: videoConstraints, audio: false },
          videoRef.current,
          (result) => {
            if (!result) return;
            const code = result.getText().trim();
            const now = Date.now();
            if (
              code === lastScanRef.current.code &&
              now - lastScanRef.current.at < 1500
            ) {
              return;
            }
            lastScanRef.current = { code, at: now };
            setLastDetected(code);
            void scanCode(code, { loud: true });
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;

        try {
          const available =
            await BrowserMultiFormatReader.listVideoInputDevices();
          if (!cancelled) {
            setDevices(available);
          }
        } catch {
          // ignore device enumeration errors
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to access camera. Ensure HTTPS or localhost permissions."
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
    };
  }, [facingMode, selectedDeviceId, scanCode]);

  const handleFlipCamera = () => {
    unlockAudio();
    setSelectedDeviceId("");
    setFacingMode((prev) => (prev === "environment" ? "user" : "environment"));
  };

  return (
    <aside
      className="flex w-full shrink-0 flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:w-80 xl:w-[340px]"
      onPointerDown={() => unlockAudio()}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-1.5">
            <Camera className="h-4 w-4 text-amber-600" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Scanner ({facingMode === "environment" ? "Back" : "Front"})
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                playSuccessBeep(true);
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              title="Test loud scanner beep"
            >
              <Volume2 className="h-3 w-3 text-emerald-600" />
              Beep
            </button>
            <button
              type="button"
              onClick={handleFlipCamera}
              className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              title="Switch between Back and Front camera"
            >
              <RefreshCw className="h-3 w-3" />
              {facingMode === "environment" ? "Front" : "Back"}
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Close camera (F3 / Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {devices.length > 1 && (
          <select
            value={selectedDeviceId}
            onChange={(e) => {
              unlockAudio();
              setSelectedDeviceId(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs text-slate-800"
          >
            <option value="">
              Auto ({facingMode === "environment" ? "Back Camera" : "Front Camera"})
            </option>
            {devices.map((d, idx) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-black">
          {error ? (
            <div className="bg-rose-50 p-4 text-center text-xs text-rose-700">
              {error}
            </div>
          ) : (
            <div className="relative">
              <video
                ref={videoRef}
                className="aspect-video max-h-52 w-full object-cover lg:max-h-none"
                muted
                playsInline
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-20 w-48 rounded-lg border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]" />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-[11px] text-slate-500">
        <span className="truncate pr-2">
          {lastDetected
            ? `Scanned: ${lastDetected}`
            : "Align barcode / QR inside frame"}
        </span>
        <button
          type="button"
          onClick={() => setActiveModal(null)}
          className="shrink-0 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-200"
        >
          Close (F3)
        </button>
      </div>
    </aside>
  );
};
