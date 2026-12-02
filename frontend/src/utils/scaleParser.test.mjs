import assert from "node:assert/strict";
import test from "node:test";

function parseSerialScaleLine(rawLine) {
  const clean = rawLine.trim();
  if (!clean) return null;
  const isUnstable = /\b(US|UNSTABLE|DYN)\b/i.test(clean);
  const isStable = /\b(ST|STABLE)\b/i.test(clean) || !isUnstable;
  const match = clean.match(/([+-]?\s*\d+(?:\.\d+)?)\s*(kg|g|gm|gms)?\b/i);
  if (!match) return null;
  const rawValue = parseFloat(match[1].replace(/\s+/g, ""));
  if (Number.isNaN(rawValue) || rawValue < 0) return null;
  const unit = (match[2] || "kg").toLowerCase();
  const weightKg =
    unit === "g" || unit === "gm" || unit === "gms"
      ? Number((rawValue / 1000).toFixed(3))
      : Number(rawValue.toFixed(3));
  return { weightKg, isStable, rawLine: clean };
}

test("parses stable KG serial scale frames", () => {
  const res = parseSerialScaleLine("ST,GS,+  1.250 kg");
  assert.equal(res.weightKg, 1.25);
  assert.equal(res.isStable, true);
});

test("converts gram frames to KG and marks unstable", () => {
  const res = parseSerialScaleLine("US,NT,  750 g");
  assert.equal(res.weightKg, 0.75);
  assert.equal(res.isStable, false);
});

test("parses plain numeric scale output", () => {
  const res = parseSerialScaleLine("+002.345");
  assert.equal(res.weightKg, 2.345);
});
