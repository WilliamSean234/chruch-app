import test from "node:test";
import assert from "node:assert/strict";
import { EVENT_COLORS, EVENT_COLOR_KEYS, RESERVED_COLORS, toneFor } from "../src/lib/ui";
import { z } from "zod";
import { colorField, markerField } from "../src/lib/eventLook";

test("warna pilihan mengalahkan warna menurut judul; tanpa pilihan tetap menurut judul", () => {
  assert.equal(toneFor("Ibadah Minggu I").dot, "#3037A8");
  assert.equal(toneFor("Ibadah Minggu I", null).dot, "#3037A8");
  assert.equal(toneFor("Ibadah Minggu I", "merah").dot, EVENT_COLORS.merah.dot);
  assert.equal(toneFor("Natal Rayon", "hijau").short, "Natal Rayon");
  assert.equal(toneFor("Ibadah Natal", "hijau").short, "Natal");
  assert.equal(toneFor("Natal", "bukan-warna").dot, toneFor("Natal").dot); // kunci tak dikenal diabaikan
});

test("warna yang bisa dipilih tidak sama dengan warna jenis kegiatan bawaan", () => {
  const reserved = new Set(RESERVED_COLORS.map((c) => c.dot.toLowerCase()));
  for (const k of EVENT_COLOR_KEYS) assert.ok(!reserved.has(EVENT_COLORS[k].dot.toLowerCase()), k);
  assert.equal(new Set(EVENT_COLOR_KEYS.map((k) => EVENT_COLORS[k].dot)).size, EVENT_COLOR_KEYS.length);
});

test("warna dan penanda: kosong atau null diterima, nilai asing ditolak", () => {
  const body = z.object({ colorKey: colorField, marker: markerField });
  assert.deepEqual(body.parse({}), {});
  assert.equal(body.parse({ colorKey: null, marker: null }).colorKey, null);
  assert.equal(body.parse({ colorKey: "merah", marker: "LINGKARAN" }).marker, "LINGKARAN");
  assert.throws(() => body.parse({ colorKey: "ungu-neon" }));
  assert.throws(() => body.parse({ marker: "NAGA" }));
});
