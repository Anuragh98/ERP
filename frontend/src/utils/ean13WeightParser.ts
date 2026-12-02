/**
 * Weighing-scale EAN-13 barcode parser (prefix 20-29: PP IIIII WWWWW C).
 * Extracts 5-digit PLU code and weight in KG (grams / 1000).
 */

export interface WeightBarcodeResult {
  isWeightBarcode: boolean;
  prefix: string;
  pluCode: string;
  weightGrams: number;
  weightKg: number;
  rawCode: string;
}

export function computeEan13CheckDigit(firstTwelve: string): string {
  if (!/^\d{12}$/.test(firstTwelve)) {
    throw new Error("EAN-13 base must be exactly 12 digits.");
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(firstTwelve[i]);
    sum += i % 2 === 1 ? digit * 3 : digit;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return computeEan13CheckDigit(code.slice(0, 12)) === code[12];
}

export function parseEan13WeightBarcode(
  rawCode: string,
  requireValidChecksum = true
): WeightBarcodeResult | null {
  const code = rawCode.trim();
  if (!/^\d{13}$/.test(code)) return null;

  const prefixNum = Number(code.slice(0, 2));
  if (prefixNum < 20 || prefixNum > 29) return null;

  if (requireValidChecksum && !isValidEan13(code)) {
    return null;
  }

  const pluCode = code.slice(2, 7);
  const weightGrams = parseInt(code.slice(7, 12), 10);
  const weightKg = Number((weightGrams / 1000).toFixed(3));

  return {
    isWeightBarcode: true,
    prefix: code.slice(0, 2),
    pluCode,
    weightGrams,
    weightKg,
    rawCode: code,
  };
}
