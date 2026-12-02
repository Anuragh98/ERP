/**
 * Web Serial API adapter for live RS-232 / USB digital weighing scales (Chrome / Edge).
 */
import { parseSerialScaleLine, type ParsedScaleReading } from "./scaleParser";

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

class WebSerialScaleService {
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private keepReading = false;

  isSupported(): boolean {
    return (
      typeof navigator !== "undefined" &&
      "serial" in navigator &&
      typeof (navigator as NavigatorWithSerial).serial?.requestPort === "function"
    );
  }

  async connect(
    onReading: (reading: ParsedScaleReading) => void,
    onDisconnect: (reason?: string) => void,
    baudRate = 9600
  ): Promise<void> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      throw new Error(
        "Web Serial API is not supported in this browser. Use Chrome or Edge on desktop."
      );
    }

    await this.disconnect();

    const port = await nav.serial.requestPort();
    await port.open({ baudRate });
    this.port = port;
    this.keepReading = true;

    void this.readLoop(port, onReading, onDisconnect);
  }

  private async readLoop(
    port: SerialPortLike,
    onReading: (reading: ParsedScaleReading) => void,
    onDisconnect: (reason?: string) => void
  ): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (this.keepReading && port.readable) {
        const reader = port.readable.getReader();
        this.reader = reader;
        try {
          while (this.keepReading) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n|\r/);
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const parsed = parseSerialScaleLine(line);
              if (parsed) {
                onReading(parsed);
              }
            }
          }
        } finally {
          reader.releaseLock();
          this.reader = null;
        }
      }
    } catch (err) {
      if (this.keepReading) {
        onDisconnect(
          err instanceof Error ? err.message : "Serial scale disconnected"
        );
      }
    }
  }

  async disconnect(): Promise<void> {
    this.keepReading = false;
    try {
      await this.reader?.cancel();
    } catch {
      // ignore cancel errors
    }
    this.reader = null;
    try {
      await this.port?.close();
    } catch {
      // ignore close errors
    }
    this.port = null;
  }
}

export const webSerialScale = new WebSerialScaleService();
