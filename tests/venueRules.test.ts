import test from "node:test";
import assert from "node:assert/strict";
import { cleanVenue, venueProblem, VENUE_MAX } from "../src/lib/venueRules";

test("cleanVenue: spasi ganda dan tepi dibuang", () => {
  assert.equal(cleanVenue("  Gedung   Graha  Pena "), "Gedung Graha Pena");
  assert.equal(cleanVenue(null), "");
  assert.equal(cleanVenue(undefined), "");
});

test("venueProblem: kosong, terlalu pendek, terlalu panjang, dan layak", () => {
  assert.match(venueProblem("")!, /Isi nama tempat/);
  assert.match(venueProblem("  A ")!, /Isi nama tempat/);
  assert.match(venueProblem("x".repeat(VENUE_MAX + 1))!, /paling banyak/);
  assert.equal(venueProblem("Hotel Mercure"), null);
});
