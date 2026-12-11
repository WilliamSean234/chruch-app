import { test } from "node:test";
import assert from "node:assert/strict";
import { groupRuns, GAP_MS, type LightRow } from "../src/lib/auditGroups";

const at = (min: number) => new Date(Date.UTC(2026, 11, 11, 10, 0, 0) - min * 60_000);
const row = (id: string, min: number, action = "assignment.upload", userId: string | null = "u1"): LightRow => ({ id, createdAt: at(min), action, userId });

test("unggah jadwal berurutan dari satu orang dilipat jadi satu kelompok", () => {
  const runs = groupRuns([row("a", 0), row("b", 1), row("c", 2)]);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0]!.map((r) => r.id), ["a", "b", "c"]);
});

test("beda pengguna, beda aksi, atau jeda panjang memutus kelompok", () => {
  const runs = groupRuns([row("a", 0), row("b", 1, "assignment.upload", "u2"), row("c", 2), row("d", 2 + GAP_MS / 60_000 + 1)]);
  assert.deepEqual(runs.map((r) => r.map((x) => x.id)), [["a"], ["b"], ["c"], ["d"]]);
});

test("aksi biasa tidak pernah dilipat, juga yang berurutan", () => {
  const runs = groupRuns([row("a", 0, "event.update"), row("b", 1, "event.update")]);
  assert.equal(runs.length, 2);
});

test("urutan terbaru dulu dipertahankan antar kelompok", () => {
  const runs = groupRuns([row("a", 0, "event.update"), row("b", 1), row("c", 2), row("d", 3, "event.update")]);
  assert.deepEqual(runs.map((r) => r.map((x) => x.id)), [["a"], ["b", "c"], ["d"]]);
});
