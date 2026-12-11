import { test } from "node:test";
import assert from "node:assert/strict";
import { alertFireAt, alertLabel, alertWhen, ALERT_OPTIONS, isAlertMinutes, MAX_ALERT_MINUTES } from "../src/lib/alertOptions";

test("hanya menit yang ada di daftar pilihan yang sah", () => {
  for (const o of ALERT_OPTIONS) assert.ok(isAlertMinutes(o.minutes));
  assert.ok(!isAlertMinutes(7));
  assert.ok(!isAlertMinutes(-5));
  assert.ok(!isAlertMinutes("30"));
  assert.equal(Math.max(...ALERT_OPTIONS.map((o) => o.minutes)), MAX_ALERT_MINUTES);
});

test("waktu alert dihitung mundur dari mulai acara", () => {
  const start = new Date("2026-12-20T00:00:00Z");
  assert.equal(alertFireAt(start, 30).toISOString(), "2026-12-19T23:30:00.000Z");
  assert.equal(alertFireAt(start, 0).toISOString(), start.toISOString());
  assert.equal(alertFireAt(start, 1440).toISOString(), "2026-12-19T00:00:00.000Z");
});

test("label dan kalimat pesan alert", () => {
  assert.equal(alertLabel(null), "Tidak ada");
  assert.equal(alertLabel(0), "Saat acara dimulai");
  assert.equal(alertLabel(60), "1 jam sebelumnya");
  assert.equal(alertWhen(0), "dimulai sekarang");
  assert.equal(alertWhen(30), "30 menit lagi");
  assert.equal(alertWhen(120), "2 jam lagi");
  assert.equal(alertWhen(2880), "2 hari lagi");
});
