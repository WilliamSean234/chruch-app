import { test } from "node:test";
import assert from "node:assert/strict";
import { audienceLabel, audienceOptions, isLiturgos, isStaffAudience, seatInAudience, teamAudience } from "../src/lib/notifyAudience";

test("Semua mencakup PIC dan Pembicara", () => {
  assert.equal(seatInAudience("ALL", "Penatalayan ibadah", "PIC"), true);
  assert.equal(seatInAudience("ALL", "Penatalayan ibadah", "Pembicara"), true);
});

test("Praise & Worship: pemusik, singer, liturgos; bukan PIC atau Pembicara", () => {
  assert.equal(seatInAudience("PW", "Penatalayan ibadah", "Singer"), true);
  assert.equal(seatInAudience("PW", "Penatalayan ibadah", "Gitar"), true);
  assert.equal(seatInAudience("PW", "Penatalayan ibadah", "Liturgos"), true);
  assert.equal(seatInAudience("PW", "Tim pemusik", "Drum"), true);
  assert.equal(seatInAudience("PW", "Penatalayan ibadah", "PIC"), false);
  assert.equal(seatInAudience("PW", "Penatalayan ibadah", "Pembicara"), false);
  assert.equal(seatInAudience("PW", "Tim EBM", "Operator"), false);
});

test("EBM dan Usher sesuai tim kursinya", () => {
  assert.equal(seatInAudience("EBM", "Tim EBM", "Operator"), true);
  assert.equal(seatInAudience("EBM", "Usher", "Usher 1"), false);
  assert.equal(seatInAudience("USHER", "Usher", "Usher 1"), true);
  assert.equal(seatInAudience("USHER", "Tim EBM", "Operator"), false);
});

test("isStaffAudience hanya menerima pilihan yang dikenal", () => {
  assert.equal(isStaffAudience("PW"), true);
  assert.equal(isStaffAudience("SEMUA"), false);
});

test("Liturgos/WL dikenali dari nama posisi", () => {
  assert.equal(isLiturgos("Liturgos (WL)"), true);
  assert.equal(isLiturgos("WL"), true);
  assert.equal(isLiturgos("  liturgos"), true);
  assert.equal(isLiturgos("PIC"), false);
  assert.equal(isLiturgos("Piano"), false);
});

test("Tim khusus acara: satu pilihan per tim, tidak ikut P&W, EBM, atau Usher", () => {
  const a = teamAudience("Choir");
  assert.equal(isStaffAudience(a), true);
  assert.equal(isStaffAudience("TEAM:"), false);
  assert.equal(seatInAudience(a, "Choir", "choir 1", true), true);
  assert.equal(seatInAudience(a, "Drama", "PIC", true), false);
  assert.equal(seatInAudience(a, "Choir", "PIC", false), false); // tim biasa bernama sama tidak ikut
  assert.equal(seatInAudience("ALL", "Choir", "choir 1", true), true);
  assert.equal(seatInAudience("PW", "Tim pemusik", "Drum", true), false);
  assert.equal(audienceLabel(a), "Tim Choir");
  assert.equal(audienceLabel("TEAM:Tim Drama"), "Tim Drama");
  assert.equal(audienceLabel("PW"), "Tim Praise & Worship");
  assert.deepEqual(audienceOptions(["Choir", "Drama"]).map((o) => o.value), ["ALL", "PW", "EBM", "USHER", "TEAM:Choir", "TEAM:Drama"]);
});
