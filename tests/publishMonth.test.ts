import test from "node:test";
import assert from "node:assert/strict";
import { monthQuery, publishManyBody } from "../src/lib/publishMonth";

test("terbit sebulan: bulan harus YYYY-MM yang sah", () => {
  assert.equal(monthQuery.safeParse({ month: "2027-01" }).success, true);
  assert.equal(monthQuery.safeParse({ month: "2027-13" }).success, false);
  assert.equal(monthQuery.safeParse({ month: "2027-1" }).success, false);
  assert.equal(monthQuery.safeParse({}).success, false);
});

test("terbit massal: minimal satu dan paling banyak 200 acara, semuanya UUID", () => {
  const id = "6f0c1e2a-1b2c-4d3e-8f90-123456789abc";
  assert.equal(publishManyBody.safeParse({ ids: [id] }).success, true);
  assert.equal(publishManyBody.safeParse({ ids: [] }).success, false);
  assert.equal(publishManyBody.safeParse({ ids: ["bukan-uuid"] }).success, false);
  assert.equal(publishManyBody.safeParse({ ids: Array.from({ length: 201 }, () => id) }).success, false);
});
