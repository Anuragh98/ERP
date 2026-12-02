import { useEffect, useRef } from "react";

interface UseBarcodeScannerOptions {
  onScan: (barcode: string) => void;
  enabled?: boolean;
  maxKeystrokeIntervalMs?: number;
  minLength?: number;
}

/**
 * Global HID Barcode Scanner Listener.
 * Buffers keystrokes arriving < 35ms apart ending in Enter/Tab anywhere in the window
 * without requiring input focus.
 */
export function useBarcodeScanner({
  onScan,
  enabled = true,
  maxKeystrokeIntervalMs = 35,
  minLength = 4,
}: UseBarcodeScannerOptions): void {
  const bufferRef = useRef<string>("");
  const lastKeyTimeRef = useRef<number>(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;

      const now = performance.now();
      const delta = now - lastKeyTimeRef.current;

      if (event.key === "Enter" || event.key === "Tab") {
        const scanned = bufferRef.current.trim();
        const isFastBurst = delta <= maxKeystrokeIntervalMs * 2;
        if (scanned.length >= minLength && isFastBurst) {
          event.preventDefault();
          event.stopPropagation();
          bufferRef.current = "";
          lastKeyTimeRef.current = 0;
          onScanRef.current(scanned);
          return;
        }
        bufferRef.current = "";
        lastKeyTimeRef.current = 0;
        return;
      }

      if (event.key.length === 1) {
        if (lastKeyTimeRef.current === 0 || delta > maxKeystrokeIntervalMs) {
          bufferRef.current = event.key;
        } else {
          bufferRef.current += event.key;
        }
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [enabled, maxKeystrokeIntervalMs, minLength]);
}
