import type { CartItem, CatalogVariant } from "../types/pos";

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function resolveEffectiveGstRate(
  variant: CatalogVariant,
  effectiveUnitPrice: number
): number {
  if (variant.is_apparel_slab) {
    return effectiveUnitPrice <= 1000 ? 5 : 12;
  }
  return Number(variant.gst_rate);
}

export function computeCartLine(
  variant: CatalogVariant,
  quantity: number,
  discountPercent = 0,
  isInterstate = false,
  unitPriceOverride?: number
): CartItem {
  const unitPrice = unitPriceOverride ?? Number(variant.selling_price);
  const discPct = Math.max(0, Math.min(100, discountPercent));
  const discFactor = (100 - discPct) / 100;
  const effectiveUnitPrice = unitPrice * discFactor;
  const gross = r2(unitPrice * quantity);
  const discountedBase = r2(gross * discFactor);
  const gstRate = resolveEffectiveGstRate(variant, effectiveUnitPrice);

  let lineTotal: number;
  let taxableValue: number;
  if (variant.tax_inclusive) {
    lineTotal = discountedBase;
    taxableValue = r2(lineTotal / (1 + gstRate / 100));
  } else {
    taxableValue = discountedBase;
    const taxAmt = r2(taxableValue * (gstRate / 100));
    lineTotal = r2(taxableValue + taxAmt);
  }

  const taxTotal = r2(lineTotal - taxableValue);
  let cgstRate = 0;
  let sgstRate = 0;
  let igstRate = 0;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (isInterstate) {
    igstRate = gstRate;
    igstAmount = taxTotal;
  } else {
    cgstRate = r2(gstRate / 2);
    sgstRate = r2(gstRate / 2);
    cgstAmount = r2(taxTotal / 2);
    sgstAmount = r2(taxTotal - cgstAmount);
  }

  return {
    variant,
    quantity,
    unitPrice,
    discountPercent: discPct,
    effectiveGstRate: gstRate,
    taxableValue,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    igstRate,
    igstAmount,
    lineTotal,
  };
}

export function computeBillSummary(items: CartItem[], billDiscountAmount = 0) {
  const rawTotal = items.reduce((acc, item) => acc + item.lineTotal, 0);
  const extraDisc = Math.max(0, Math.min(billDiscountAmount, rawTotal));
  const scale = rawTotal > 0 && extraDisc > 0 ? (rawTotal - extraDisc) / rawTotal : 1;

  let subtotal = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let itemDiscounts = 0;
  let netTotal = 0;

  for (const item of items) {
    const gross = r2(item.unitPrice * item.quantity);
    itemDiscounts += r2(gross - item.lineTotal);
    const scaledLine = r2(item.lineTotal * scale);
    const scaledTaxable = r2(item.taxableValue * scale);
    const scaledTax = r2(scaledLine - scaledTaxable);
    subtotal += scaledTaxable;
    if (item.igstRate > 0) {
      totalIgst += scaledTax;
    } else {
      const c = r2(scaledTax / 2);
      totalCgst += c;
      totalSgst += r2(scaledTax - c);
    }
    netTotal += scaledLine;
  }

  const grandTotal = Math.round(netTotal);
  const roundOff = r2(grandTotal - netTotal);

  return {
    subtotal: r2(subtotal),
    totalCgst: r2(totalCgst),
    totalSgst: r2(totalSgst),
    totalIgst: r2(totalIgst),
    discountAmount: r2(itemDiscounts + extraDisc),
    roundOff,
    grandTotal,
  };
}
