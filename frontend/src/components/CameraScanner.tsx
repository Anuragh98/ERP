import React, { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Camera, ImagePlus, RefreshCw, Volume2, X } from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import { playErrorBuzz, playSuccessBeep, unlockAudio } from "../utils/audioFeedback";

let cameraOpChain: Promise<void> = Promise.resolve();

function queueCameraOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = cameraOpChain.then(fn, fn);
  cameraOpChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function acquireCameraStream(
  facingMode: "environment" | "user",
  selectedDeviceId: string
): Promise<MediaStream> {
  if (selectedDeviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: selectedDeviceId } },
        audio: false,
      });
    } catch {
      return await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode } },
        audio: false,
      });
    } catch {
      return await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
  }
}

export const CameraScanner: React.FC = () => {
  const { setActiveModal, scanCode, showToast } = usePosStore();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanCodeRef = useRef(scanCode);
  scanCodeRef.current = scanCode;
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const [error, setError] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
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
    let ownedStream: MediaStream | null = null;
    let ownedControls: IScannerControls | null = null;
    const reader = new BrowserMultiFormatReader();

    const stopOwnedSession = () => {
      if (ownedControls) {
        try {
          ownedControls.stop();
        } catch {
          // ignore
        }
        if (controlsRef.current === ownedControls) {
          controlsRef.current = null;
        }
        ownedControls = null;
      }
      if (ownedStream) {
        for (const track of ownedStream.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        if (videoRef.current && videoRef.current.srcObject === ownedStream) {
          videoRef.current.srcObject = null;
        }
        if (streamRef.current === ownedStream) {
          streamRef.current = null;
        }
        ownedStream = null;
      }
    };

    async function startCamera() {
      setError(null);
      setVideoReady(false);

      if (
        typeof window !== "undefined" &&
        (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      ) {
        setError(
          `Live camera requires HTTPS (or localhost). Current URL (${window.location.origin}) is HTTP — open via https://${window.location.host} or use "Scan Photo" below.`
        );
        return;
      }

      try {
        // Serialize camera acquisition so StrictMode unmount finishes releasing the stream before re-mount
        const stream = await queueCameraOp(async () => {
          if (cancelled) return null;
          if (controlsRef.current) {
            controlsRef.current.stop();
            controlsRef.current = null;
          }
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
          }
          const acquired = await acquireCameraStream(
            facingMode,
            selectedDeviceId
          );
          if (cancelled) {
            acquired.getTracks().forEach((t) => t.stop());
            return null;
          }
          return acquired;
        });

        if (!stream) return;
        if (cancelled || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        ownedStream = stream;
        streamRef.current = stream;

        const videoEl = videoRef.current;
        videoEl.srcObject = stream;
        videoEl.muted = true;
        videoEl.playsInline = true;
        try {
          await videoEl.play();
        } catch {
          // autoPlay / playsInline fallback handled once metadata arrives
        }

        if (cancelled) {
          stopOwnedSession();
          return;
        }

        const controls = await reader.decodeFromStream(
          stream,
          videoEl,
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
            void scanCodeRef.current(code, { loud: true });
          }
        );

        if (cancelled) {
          controls.stop();
          stopOwnedSession();
          return;
        }
        ownedControls = controls;
        controlsRef.current = controls;
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          setVideoReady(true);
        }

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
        stopOwnedSession();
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
      stopOwnedSession();
    };
  }, [facingMode, selectedDeviceId]);

  const handleFlipCamera = () => {
    unlockAudio();
    setSelectedDeviceId("");
    setFacingMode((prev) => (prev === "environment" ? "user" : "environment"));
  };

  const handlePhotoScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    unlockAudio();

    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const code = result.getText().trim();
      setLastDetected(code);
      await scanCode(code, { loud: true });
    } catch {
      playErrorBuzz();
      showToast("error", "Could not detect a barcode/QR in that photo.");
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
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
            <div className="space-y-3 bg-rose-50 p-4 text-center text-xs text-rose-800">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                <ImagePlus className="h-4 w-4" />
                Scan Photo / Camera Shot
              </button>
            </div>
          ) : (
            <div className="relative">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                onLoadedData={() => setVideoReady(true)}
                onPlaying={() => setVideoReady(true)}
                className="aspect-video max-h-52 w-full object-cover lg:max-h-none"
              />
              {!videoReady && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs font-medium text-slate-200">
                  Starting camera...
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-20 w-48 rounded-lg border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]" />
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handlePhotoScan(e)}
          className="hidden"
        />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-500">
        <span className="truncate">
          {lastDetected
            ? `Scanned: ${lastDetected}`
            : "Align barcode / QR inside frame"}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
            title="Capture photo or upload barcode image (works over HTTP too)"
          >
            <ImagePlus className="h-3.5 w-3.5 text-amber-600" />
            Photo
          </button>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-200"
          >
            Close (F3)
          </button>
        </div>
      </div>
    </aside>
  );
};
