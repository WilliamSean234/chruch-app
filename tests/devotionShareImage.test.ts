import test from "node:test";
import assert from "node:assert/strict";
import { fitText, mixHex, wrapText } from "../src/lib/devotionShareImage";

const m = (s: string) => s.length * 10; // lebar tiruan: 10 per huruf

test("campur warna", () => {
  assert.equal(mixHex("#ffffff", 100, "#000000"), "#ffffff");
  assert.equal(mixHex("#ffffff", 0, "#000000"), "#000000");
  assert.equal(mixHex("#ff0000", 50, "#000000"), "#800000");
});

test("pecah baris: per kata, baris baru asli dipertahankan, kata panjang dipotong", () => {
  assert.deepEqual(wrapText("satu dua tiga empat", 90, m), ["satu dua", "tiga", "empat"]);
  assert.deepEqual(wrapText("a\n\nb", 100, m), ["a", "", "b"]);
  const l = wrapText("abcdefghijklmnopqrstuvwxyz", 100, m);
  assert.ok(l.every((x) => x.length <= 10) && l.join("") === "abcdefghijklmnopqrstuvwxyz");
  assert.deepEqual(wrapText("", 100, m), [""]);
});

test("muatkan teks: ukuran turun sampai muat, atau dipotong dengan …", () => {
  const measureAt = (size: number) => (s: string) => s.length * size * 0.5;
  const short = fitText("kata kata kata", 400, 400, { max: 60, min: 20, lineHeight: 1.4, measureAt });
  assert.equal(short.cut, false);
  assert.ok(short.size > 20);
  const long = fitText("kata ".repeat(400), 400, 200, { max: 60, min: 20, lineHeight: 1.4, measureAt });
  assert.equal(long.cut, true);
  assert.equal(long.size, 20);
  assert.ok(long.lines.length <= Math.floor(200 / 28) && long.lines.at(-1)!.endsWith("…"));
});
