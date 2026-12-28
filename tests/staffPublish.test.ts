import test from "node:test";
import assert from "node:assert/strict";
import { staffGroupOfTeam, staffPublished, staffPublishBlock } from "../src/lib/staffPublish";

test("kelompok petugas: EBM tetap sendiri, sisanya TKI", () => {
  assert.equal(staffGroupOfTeam({ name: "Tim EBM" }), "EBM");
  assert.equal(staffGroupOfTeam({ name: "Usher" }), "TKI");
  assert.equal(staffGroupOfTeam({ name: "Penatalayan ibadah" }), "TKI");
  assert.equal(staffGroupOfTeam({ name: "Tim pemusik" }), "TKI");
  assert.equal(staffGroupOfTeam({ name: "Panitia Natal" }), "TKI");
  assert.equal(staffGroupOfTeam({ name: "Tim EBM", eventId: "x" }), "TKI"); // tim khusus acara selalu TKI
});

test("status terbit petugas per kelompok", () => {
  const e = { staffTkiAt: new Date(), staffEbmAt: null };
  assert.equal(staffPublished(e, "TKI"), true);
  assert.equal(staffPublished(e, "EBM"), false);
  assert.equal(staffPublished({}, "TKI"), false);
});

test("petugas yang menolak menghalangi terbit; belum dijawab tidak", () => {
  assert.equal(staffPublishBlock([{ label: "Gitar", response: null, personName: "Budi" }, { label: "Drum", response: "ACCEPTED", personName: "Ani" }]), null);
  const msg = staffPublishBlock([{ label: "Gitar", response: "DECLINED", personName: "Budi" }, { label: "Drum", response: null, personName: "Ani" }]);
  assert.match(msg ?? "", /Budi \(Gitar\)/);
  assert.doesNotMatch(msg ?? "", /Ani/);
});
