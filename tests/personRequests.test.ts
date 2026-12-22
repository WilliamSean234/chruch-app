import test from "node:test";
import assert from "node:assert/strict";
import { approveBody, listQuery, rejectBody, submitBody } from "../src/lib/personRequests";
import { slotMinistryName } from "../src/lib/personRequestSlot";

const data = { name: "Andreias", title: "Ev.", gender: "L", positionId: "6f0c1e2a-1b2c-4d3e-8f90-123456789abc", origin: "DALAM", communityIds: [], ministryIds: ["7a1d2f3b-2c3d-4e4f-9a01-23456789abcd"] };

test("pengajuan orang baru: isian wajib sama seperti data orang, gelar terpisah dari nama", () => {
  const ok = submitBody.parse({ rawName: "Ev. Andreias", source: "Jadwal EBM 2027", slots: [{ date: "2027-01-03", label: "Pemimpin Pujian" }], data });
  assert.equal(ok.data.title, "Ev.");
  assert.equal(ok.data.name, "Andreias");
  assert.equal(submitBody.safeParse({ rawName: "", source: "x", data }).success, false, "nama di file wajib");
  assert.equal(submitBody.safeParse({ rawName: "A", source: "x", data: { ...data, name: "" } }).success, false, "nama orang wajib");
  assert.deepEqual(submitBody.parse({ rawName: "A", source: "x", data }).slots, [], "kursi boleh kosong");
});

test("pengajuan: tanggal kursi harus berbentuk YYYY-MM-DD dan paling banyak 80", () => {
  assert.equal(submitBody.safeParse({ rawName: "A", source: "x", data, slots: [{ date: "3 Jan", label: "x" }] }).success, false);
  const many = Array.from({ length: 81 }, () => ({ date: "2027-01-03", label: "x" }));
  assert.equal(submitBody.safeParse({ rawName: "A", source: "x", data, slots: many }).success, false);
});

test("persetujuan dan penolakan: isian peninjau dan alasan bersifat opsional", () => {
  assert.equal(approveBody.parse({}).data, undefined);
  assert.equal(approveBody.parse({ data }).data?.name, "Andreias");
  assert.equal(rejectBody.parse({}).reason, undefined);
  assert.equal(rejectBody.safeParse({ reason: "x".repeat(201) }).success, false);
  assert.equal(listQuery.parse({}).status, "PENDING");
  assert.equal(listQuery.safeParse({ status: "LAINNYA" }).success, false);
});

test("nama pelayanan kursi dibaca dari pengajuan lama yang belum menyimpannya", () => {
  assert.equal(slotMinistryName({ date: "2027-01-03", label: "KU1", slotNo: 1, service: 1 }), "KU1");
  assert.equal(slotMinistryName({ date: "2027-01-03", label: "KU1 3 · Ibadah Minggu I", slotNo: 3, service: 1 }), "KU1");
  assert.equal(slotMinistryName({ date: "2027-01-03", label: "KU2 · Ibadah Minggu II", slotNo: 1, service: 2 }), "KU2");
  assert.equal(slotMinistryName({ date: "2027-01-03", label: "Operator 2", slotNo: 2 }), "Operator");
  assert.equal(slotMinistryName({ date: "2027-01-03", label: "apa saja", ministry: " Singer ", slotNo: 2 }), "Singer");
  assert.equal(submitBody.parse({ rawName: "A", source: "x", data, slots: [{ date: "2027-01-03", label: "x", ministry: "KU1" }] }).slots[0]!.ministry, "KU1");
});
