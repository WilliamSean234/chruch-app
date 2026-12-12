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
  assert.equal(alertFireAt(start, 1440).toISOString(), "2026-12-19T00:00:00.000Z");
});

test("label dan kalimat pesan alert", () => {
  assert.equal(alertLabel(null), "Tidak ada");
  assert.equal(alertLabel(60), "1 jam sebelumnya");
  assert.equal(alertWhen(30), "30 menit lagi");
  assert.equal(alertWhen(120), "2 jam lagi");
  assert.equal(alertWhen(2880), "2 hari lagi");
  assert.equal(alertWhen(10080), "1 minggu lagi");
});

test("pilihan alert: 30 menit, 1 jam, 2 jam, 1 hari, 2 hari, 1 minggu", () => {
  assert.deepEqual(ALERT_OPTIONS.map((o) => o.minutes), [30, 60, 120, 1440, 2880, 10080]);
  assert.equal(MAX_ALERT_MINUTES, 10080);
  assert.ok(!isAlertMinutes(0), "saat acara dimulai dan 5/10/15 menit sudah tidak ada");
  assert.ok(!isAlertMinutes(15));
});
