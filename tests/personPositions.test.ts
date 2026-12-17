import { test } from "node:test";
import assert from "node:assert/strict";
import { positionIdsOf } from "../src/lib/personPositions";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";

test("posisi orang: boleh lebih dari satu, yang pertama jadi posisi utama, tanpa duplikat", () => {
  assert.deepEqual(positionIdsOf({ positionIds: [A, B, A] }), [A, B]);
  assert.deepEqual(positionIdsOf({ positionIds: [B, A] }), [B, A]);
});

test("posisi orang: klien lama yang hanya mengirim positionId tetap diterima", () => {
  assert.deepEqual(positionIdsOf({ positionId: A }), [A]);
  assert.deepEqual(positionIdsOf({ positionId: A, positionIds: [] }), [A]);
});

test("posisi orang: tanpa posisi sama sekali = kosong (ditolak oleh validasi)", () => {
  assert.deepEqual(positionIdsOf({}), []);
});
