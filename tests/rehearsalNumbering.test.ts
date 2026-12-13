import test from "node:test";
import assert from "node:assert/strict";
import { numberRehearsals } from "../src/lib/rehearsalRules";

const at = (d: string, h: number) => new Date(`2026-12-${d}T${String(h).padStart(2, "0")}:00:00.000Z`);
const s = (id: string, eventId: string, day: string, h: number) => ({ id, eventId, startsAt: at(day, h), endsAt: at(day, h + 2) });

test("nomor latihan menurut urutan waktu, bukan urutan dibuat", () => {
  // dibuat dulu tanggal 19, lalu ditambah tanggal 17: tanggal 17 jadi Latihan 1
  const n = numberRehearsals([s("a19", "m1", "19", 3), s("a17", "m1", "17", 11)], (e) => e);
  assert.equal(n.get("a17"), 1);
  assert.equal(n.get("a19"), 2);
});

test("latihan kembar Ibadah Minggu 1 dan 2 bernomor sama, apa pun urutan dibuatnya", () => {
  // Minggu I punya nomor lama 1,2 sedangkan Minggu II 3,4 (urutan dibuat berbeda): tetap sama di keduanya
  const sessions = [s("i-19", "m1", "19", 3), s("i-17", "m1", "17", 11), s("ii-17", "m2", "17", 11), s("ii-19", "m2", "19", 3)];
  const n = numberRehearsals(sessions, () => "pasangan");
  assert.equal(n.get("i-17"), 1);
  assert.equal(n.get("ii-17"), 1);
  assert.equal(n.get("i-19"), 2);
  assert.equal(n.get("ii-19"), 2);
});

test("satu ibadah sendiri dan kelompok lain tidak saling memengaruhi", () => {
  const n = numberRehearsals([s("x1", "natal", "24", 9), s("y1", "minggu", "13", 9), s("y2", "minggu", "13", 15)], (e) => e);
  assert.equal(n.get("x1"), 1);
  assert.equal(n.get("y1"), 1);
  assert.equal(n.get("y2"), 2);
});

test("sesi satu pasangan yang hanya ada di satu ibadah tetap mendapat nomor urutan waktu bersama", () => {
  const n = numberRehearsals([s("i-a", "m1", "17", 11), s("i-b", "m1", "19", 3), s("ii-b", "m2", "19", 3)], () => "p");
  assert.equal(n.get("i-a"), 1);
  assert.equal(n.get("i-b"), 2);
  assert.equal(n.get("ii-b"), 2);
});
