import { test } from "node:test";
import assert from "node:assert/strict";
import { nextVersion, versionLabel, versionParts, versionedTitle } from "../src/lib/setlistRules";

test("akhiran versi dikenali: v.01, v.2, huruf besar, spasi ekstra", () => {
  assert.deepEqual(versionParts("Way Maker v.02"), { base: "Way Maker", n: 2 });
  assert.deepEqual(versionParts("Way Maker V.3 "), { base: "Way Maker", n: 3 });
  assert.deepEqual(versionParts("Way Maker"), { base: "Way Maker", n: null });
  assert.deepEqual(versionParts("Lagu v.baru"), { base: "Lagu v.baru", n: null });
  assert.deepEqual(versionParts("Version 2"), { base: "Version 2", n: null });
});

test("judul versi: dua digit", () => {
  assert.equal(versionLabel(1), "v.01");
  assert.equal(versionLabel(12), "v.12");
  assert.equal(versionedTitle("  Way Maker ", 2), "Way Maker v.02");
});

test("versi berikutnya: asli tanpa akhiran dihitung v.01, jadi usulan pertama v.02", () => {
  assert.equal(nextVersion("Way Maker", ["Way Maker", "Lagu Lain"]), 2);
  assert.equal(nextVersion("Way Maker", []), 2);
});

test("versi berikutnya: melanjutkan nomor tertinggi, termasuk usulan, dan tidak bentrok", () => {
  assert.equal(nextVersion("Way Maker", ["Way Maker v.01", "Way Maker v.02"]), 3);
  assert.equal(nextVersion("Way Maker", ["Way Maker v.01", "Way Maker v.04"]), 5);
  assert.equal(nextVersion("Way Maker v.02", ["Way Maker v.01", "Way Maker v.02"]), 3); // dari judul yang sudah bernomor pun dasarnya sama
});

test("versi berikutnya: huruf besar, tanda baca, dan spasi tidak membedakan keluarga; lagu lain tidak ikut", () => {
  assert.equal(nextVersion("Way Maker", ["way-maker v.03", "Waymaker Live v.09"]), 4);
  assert.equal(nextVersion("Way Maker", ["Way Makers v.07"]), 2);
});
