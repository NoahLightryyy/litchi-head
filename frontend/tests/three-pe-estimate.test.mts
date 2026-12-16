import assert from "node:assert/strict";
import test from "node:test";

import { epsTtm, estimatePe } from "../lib/three/pe-estimate.ts";

const rows = [
  { report_date: "2026-09-30", eps: 53.3702 },
  { report_date: "2026-06-30", eps: 36.8243 },
  { report_date: "2025-12-31", eps: 68.64 },
  { report_date: "2025-09-30", eps: 51.53 },
];

test("TTM = current YTD + last annual - last year's same period", () => {
  const t = epsTtm(rows)!;
  assert.ok(Math.abs(t.value - (53.3702 + 68.64 - 51.53)) < 1e-9);
  assert.deepEqual(t.periods, ["2026-09-30", "2025-12-31", "2025-09-30"]);
  const pe = estimatePe(1400, rows);
  assert.equal(pe.kind, "ok");
  if (pe.kind === "ok") assert.ok(Math.abs(pe.pe - 1400 / t.value) < 1e-9);
});

test("annual report uses full-year EPS directly", () => {
  assert.deepEqual(epsTtm([{ report_date: "2025-12-31", eps: 68.64 }]), { value: 68.64, periods: ["2025-12-31"] });
});

test("missing periods, loss and bad price never produce a number", () => {
  assert.equal(epsTtm(rows.filter(r => r.report_date !== "2025-09-30")), null);
  assert.equal(estimatePe(1400, [{ report_date: "2026-09-30", eps: 1 }]).kind, "missing");
  assert.equal(estimatePe(10, [{ report_date: "2025-12-31", eps: -0.5 }]).kind, "loss");
  assert.equal(estimatePe(null, rows).kind, "missing");
  assert.equal(estimatePe(1400, [{ report_date: "2025-12-31", eps: null }]).kind, "missing");
});
