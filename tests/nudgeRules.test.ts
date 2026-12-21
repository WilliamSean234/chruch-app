import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY_NAMES, MAX_NUDGE_DATE, nudgeDue, NUDGE_WINDOW_MIN, weekdayOf } from "../src/lib/nudgeRules";

test("pengingat jatuh tempo sejak jamnya sampai akhir jendela", () => {
  assert.equal(nudgeDue("12:29", "12:30"), false); // belum waktunya
  assert.equal(nudgeDue("12:30", "12:30"), true);
  assert.equal(nudgeDue("12:35", "12:30"), true); // pemanggilan 5 menit kemudian tetap kena
  assert.equal(nudgeDue("15:29", "12:30"), true); // masih dalam jendela 3 jam
  assert.equal(nudgeDue("15:30", "12:30"), false); // sudah lewat jendela
  assert.equal(NUDGE_WINDOW_MIN, 180);
});

test("jam setelah tengah malam tidak dianggap jatuh tempo untuk jam malam hari sebelumnya", () => {
  assert.equal(nudgeDue("00:10", "23:30"), false);
});

test("hari dalam pekan memakai 0 = Minggu", () => {
  assert.equal(weekdayOf("2026-12-20"), 0); // Minggu
  assert.equal(weekdayOf("2026-12-21"), 1); // Senin
  assert.equal(DAY_NAMES[weekdayOf("2026-12-26")], "Sabtu");
});

test("tanggal pengingat bulanan dibatasi 28", () => {
  assert.equal(MAX_NUDGE_DATE, 28);
});
