/**
 * Parses raw text frames emitted by RS-232 / USB retail weighing scales.
 * Supports common Indian & international scale protocols:
 * - "ST,GS,+  1.250 kg" -> 1.250
 * - "US,NT,  0.450kg"   -> 0.450
 * - "WT: 750 g"         -> 0.750
 * - "+001.350"          -> 1.350
 */
export interface ParsedScaleReading {
  weightKg: number;
  isStable: boolean;
  rawLine: string;
}

export function parseSerialScaleLine(rawLine: string): ParsedScaleReading | null {
  const clean = rawLine.trim();
  if (!clean) return null;

  const isUnstable = /\b(US|UNSTABLE|DYN)\b/i.test(clean);
  const isStable = /\b(ST|STABLE)\b/i.test(clean) || !isUnstable;

  const match = clean.match(/([+-]?\s*\d+(?:\.\d+)?)\s*(kg|g|gm|gms)?\b/i);
  if (!match) return null;

  const numericStr = match[1].replace(/\s+/g, "");
  const rawValue = parseFloat(numericStr);
  if (Number.isNaN(rawValue) || rawValue < 0) return null;

  const unit = (match[2] || "kg").toLowerCase();
  const weightKg =
    unit === "g" || unit === "gm" || unit === "gms"
      ? Number((rawValue / 1000).toFixed(3))
      : Number(rawValue.toFixed(3));

  return {
    weightKg,
    isStable,
    rawLine: clean,
  };
}
