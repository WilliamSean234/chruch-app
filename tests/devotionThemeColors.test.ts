import test from "node:test";
import assert from "node:assert/strict";
import { THEME_COLORS, THEME_COLOR_KEYS, themeColor } from "../src/lib/devotionThemeColors";
import { themeBody } from "../src/lib/devotionThemeRules";

test("palet: kunci unik, warna heksa valid, teks cukup kontras di atas latar lembut", () => {
  assert.equal(new Set(THEME_COLOR_KEYS).size, THEME_COLORS.length);
  const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  for (const c of THEME_COLORS) {
    for (const k of ["solid", "soft", "softer", "border", "ink"] as const) assert.match(c[k], /^#[0-9A-Fa-f]{6}$/, `${c.key}.${k}`);
    assert.ok(ratio(c.ink, c.soft) >= 4.5, `${c.key}: teks tema di atas latar lembut >= 4.5:1`);
    assert.ok(ratio(c.ink, c.softer) >= 4.5, `${c.key}: teks tema di atas latar paling lembut >= 4.5:1`);
    assert.ok(ratio("#FFFFFF", c.solid) >= 3, `${c.key}: teks putih di atas warna pekat >= 3:1`);
  }
});

test("kunci tak dikenal jatuh ke warna bawaan", () => {
  assert.equal(themeColor("tidak-ada").key, "indigo");
  assert.equal(themeColor(null).key, "indigo");
  assert.equal(themeColor("green").key, "green");
});

test("isian tema: nama wajib, warna harus dari palet, spasi dirapikan", () => {
  assert.equal(themeBody.parse({ name: "  Bulan   Keluarga ", color: "green" }).name, "Bulan Keluarga");
  assert.ok(!themeBody.safeParse({ name: "A", color: "green" }).success);
  assert.ok(!themeBody.safeParse({ name: "Tema", color: "#ff0000" }).success);
  assert.equal(themeBody.parse({ name: "Tema", color: "gold" }).description, "");
});
