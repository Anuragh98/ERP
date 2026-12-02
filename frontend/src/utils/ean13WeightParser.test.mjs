import assert from "node:assert/strict";
import test from "node:test";

// Pure JS mirror verification of EAN-13 check digit & 20-29 weight parser
function computeEan13CheckDigit(firstTwelve) {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(firstTwelve[i]);
    sum += i % 2 === 1 ? d * 3 : d;
  }
  return String((10 - (sum % 10)) % 10);
}

function parseEan13WeightBarcode(code) {
  if (!/^\d{13}$/.test(code)) return null;
  const prefix = Number(code.slice(0, 2));
  if (prefix < 20 || prefix > 29) return null;
  if (computeEan13CheckDigit(code.slice(0, 12)) !== code[12]) return null;
  return {
    pluCode: code.slice(2, 7),
    weightKg: Number((parseInt(code.slice(7, 12), 10) / 1000).toFixed(3)),
  };
}

test("parses 20-29 prefixed EAN-13 weighing-scale barcode", () => {
  const base12 = "211010101250";
  const full = base12 + computeEan13CheckDigit(base12);
  const parsed = parseEan13WeightBarcode(full);
  assert.deepEqual(parsed, { pluCode: "10101", weightKg: 1.25 });
});

test("rejects non-scale prefix and invalid checksum", () => {
  assert.equal(parseEan13WeightBarcode("8901010101257"), null);
  assert.equal(parseEan13WeightBarcode("2110101012509"), null);
});
