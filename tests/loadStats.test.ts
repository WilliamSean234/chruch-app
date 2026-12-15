import { test } from "node:test";
import assert from "node:assert/strict";
import { agoText, buildLoad, DEFAULT_LOAD_RULE, dayGap, displayName, gapBefore, hintText, isDefaultRule, levelOfGap, loadFileName, loadHint, loadRuleError, loadRuleText, rangeError, seatLabel, shiftDay, sortLoad, teamsText, visitRuleText, levelOfVisits, type LoadSeat } from "../src/lib/loadStats";

const seat = (personId: string, eventId: string, at: string, team: string, ministry: string, name = personId.toUpperCase()): LoadSeat =>
  ({ personId, personName: name, eventId, at, day: at.slice(0, 10), teamTypeId: `t-${team}`, teamName: team, ministryName: ministry, title: `Ibadah ${eventId}`, seat: ministry });

test("dua kursi di ibadah yang sama dihitung satu ibadah, kursinya tetap dihitung", () => {
  const { rows } = buildLoad([
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "MC"),
    seat("a", "e2", "2026-12-13T02:00:00.000Z", "Musik", "Keyboard"),
  ], []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.events, 2);
  assert.equal(rows[0]!.seats, 3);
});

test("orang yang melayani di dua tim: satu baris, rincian per tim, total tidak ganda", () => {
  const { rows, summary } = buildLoad([
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "EBM", "Pembaca"), // ibadah yang sama, tim lain
    seat("a", "e2", "2026-12-13T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e3", "2026-12-20T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e4", "2026-12-27T02:00:00.000Z", "EBM", "Pembaca"),
  ], []);
  assert.equal(rows.length, 1);
  const r = rows[0]!;
  assert.equal(r.events, 4); // e1..e4, e1 hanya satu kali
  assert.equal(r.seats, 5);
  assert.deepEqual(r.teams.map((t) => [t.team, t.events, t.seats]), [["Musik", 3, 3], ["EBM", 2, 2]]);
  assert.equal(teamsText(r.teams), "Musik 3, EBM 2");
  assert.equal(summary.serving, 1);
  assert.equal(summary.events, 4);
});

test("posisi utama = yang paling sering; sama banyak = urutan huruf; tanggal terakhir = yang terbaru", () => {
  const { rows } = buildLoad([
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e2", "2026-12-27T02:00:00.000Z", "Musik", "Gitar"),
    seat("a", "e3", "2026-12-13T02:00:00.000Z", "Musik", "Gitar"),
    seat("b", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Vokal"),
    seat("b", "e2", "2026-12-27T02:00:00.000Z", "Musik", "Bass"),
  ], [], new Map(), "nama");
  const a = rows.find((r) => r.personId === "a")!;
  const b = rows.find((r) => r.personId === "b")!;
  assert.equal(a.main, "Gitar");
  assert.equal(a.last, "2026-12-27T02:00:00.000Z");
  assert.equal(b.main, "Bass"); // seri: Bass sebelum Vokal
});

test("yang belum bertugas ikut tampil; yang sudah bertugas tidak dobel", () => {
  const { rows, summary } = buildLoad(
    [seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Keyboard", "Ani")],
    [{ id: "a", name: "Ani", ministries: ["Keyboard"] }, { id: "d", name: "Dedi", ministries: ["Drum", "Gitar"] }],
    new Map([["d", "2026-11-23T02:00:00.000Z"]]),
  );
  assert.equal(rows.length, 2);
  const d = rows.find((r) => r.personId === "d")!;
  assert.equal(d.events, 0);
  assert.equal(d.level, "BELUM");
  assert.equal(d.main, "Drum");
  assert.equal(d.last, "2026-11-23T02:00:00.000Z");
  assert.deepEqual(d.teams, []);
  assert.equal(summary.idle, 1);
  assert.equal(summary.serving, 1);
});

test("belum bertugas dan belum pernah bertugas: tanggal terakhir kosong, posisi kosong bila tidak punya", () => {
  const { rows } = buildLoad([], [{ id: "x", name: "Xena", ministries: [] }]);
  assert.equal(rows[0]!.last, null);
  assert.equal(rows[0]!.main, "");
});

test("urutan: beban, paling sedikit, nama", () => {
  const base = [
    { personId: "1", name: "Citra", events: 2, seats: 2 }, { personId: "2", name: "Andi", events: 5, seats: 5 },
    { personId: "3", name: "Budi", events: 2, seats: 3 }, { personId: "4", name: "Dedi", events: 0, seats: 0 },
  ].map((r) => ({ ...r, rehearsals: 0, main: "", teams: [], can: [], services: [], last: null, closest: null, busiest: null, level: "WAJAR" as const }));
  assert.deepEqual(sortLoad(base, "beban").map((r) => r.name), ["Andi", "Budi", "Citra", "Dedi"]); // seri 2: kursi lebih banyak dulu
  assert.deepEqual(sortLoad(base, "sedikit").map((r) => r.name), ["Dedi", "Citra", "Budi", "Andi"]);
  assert.deepEqual(sortLoad(base, "nama").map((r) => r.name), ["Andi", "Budi", "Citra", "Dedi"]);
  assert.equal(base[0]!.name, "Citra"); // daftar asal tidak diubah
});

test("rentang tanggal: valid, terbalik, tidak ada di kalender, terlalu panjang", () => {
  assert.equal(rangeError("2026-12-01", "2026-12-31"), null);
  assert.equal(rangeError("2026-01-01", "2026-12-31"), null); // 365 hari
  assert.equal(rangeError("2024-01-01", "2024-12-31"), null); // 366 hari (kabisat)
  assert.match(rangeError("2026-12-31", "2026-12-01")!, /tidak boleh setelah/);
  assert.match(rangeError("2026-02-31", "2026-03-05")!, /tidak valid/);
  assert.match(rangeError("abc", "2026-03-05")!, /tidak valid/);
  assert.match(rangeError("2025-01-01", "2026-06-01")!, /12 bulan/);
});

test("nama berkas: satu bulan penuh memakai tahun-bulan", () => {
  assert.equal(loadFileName("2026-12-01", "2026-12-31"), "RITME_PELAYANAN_2026-12.xlsx");
  assert.equal(loadFileName("2024-02-01", "2024-02-29"), "RITME_PELAYANAN_2024-02.xlsx");
  assert.equal(loadFileName("2026-12-05", "2026-12-31"), "RITME_PELAYANAN_2026-12-05_2026-12-31.xlsx");
  assert.equal(loadFileName("2026-01-01", "2026-03-31"), "RITME_PELAYANAN_2026-01-01_2026-03-31.xlsx");
});

test("rincian tanggal: tiap kursi, urut tanggal; dua kursi di ibadah yang sama sama-sama tampil", () => {
  const { rows } = buildLoad([
    seat("a", "e2", "2026-12-13T02:00:00.000Z", "Musik", "Keyboard"),
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "MC"),
    seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Gitar"),
  ], []);
  const sv = rows[0]!.services;
  assert.equal(sv.length, 3);
  assert.deepEqual(sv.map((x) => x.eventId), ["e1", "e1", "e2"]);
  assert.deepEqual(sv.slice(0, 2).map((x) => x.seat), ["Gitar", "MC"]); // seri tanggal: urut nama kursi
  assert.equal(sv[0]!.team, "Musik");
});

test("daftar 'Bisa': dari catatan kemampuan, juga untuk yang sudah bertugas; kosong bila tidak tercatat", () => {
  const { rows } = buildLoad(
    [seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Keyboard"), seat("b", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Drum")],
    [{ id: "a", name: "A", ministries: ["Keyboard", "Bass"] }],
  );
  assert.deepEqual(rows.find((r) => r.personId === "a")!.can, ["Keyboard", "Bass"]);
  assert.deepEqual(rows.find((r) => r.personId === "b")!.can, []);
});

test("nama bergelar dan nama kursi", () => {
  assert.equal(displayName({ name: "Yosi", title: "Ps." }), "Ps. Yosi");
  assert.equal(displayName({ name: "Ps. Yosi", title: "Ps." }), "Ps. Yosi"); // gelar sudah ada di nama
  assert.equal(displayName({ name: "Budi", title: null }), "Budi");
  assert.equal(displayName({ name: "Budi" }), "Budi");
  assert.equal(seatLabel("Gitar", 1), "Gitar");
  assert.equal(seatLabel("Gitar", 2), "Gitar 2");
});

test("Ibadah Minggu 1 dan 2 di hari yang sama dihitung satu ibadah, rincian menggabung kursi yang sama", () => {
  const withUnit = (personId: string, eventId: string, at: string, unit: string, ministry: string): LoadSeat => ({ ...seat(personId, eventId, at, "Musik", ministry), unit });
  const { rows, summary } = buildLoad([
    withUnit("a", "m1", "2026-12-06T01:00:00.000Z", "minggu:2026-12-06", "Keyboard"), // Minggu 1
    withUnit("a", "m2", "2026-12-06T03:00:00.000Z", "minggu:2026-12-06", "Keyboard"), // Minggu 2, hari yang sama
    withUnit("a", "m3", "2026-12-13T01:00:00.000Z", "minggu:2026-12-13", "Keyboard"), // Minggu depan
    withUnit("b", "m1", "2026-12-06T01:00:00.000Z", "minggu:2026-12-06", "Gitar"),
  ], []);
  const a = rows.find((r) => r.personId === "a")!;
  assert.equal(a.events, 2); // 6 Des (dua ibadah) + 13 Des
  assert.equal(a.seats, 3);
  assert.equal(a.services.length, 2); // Keyboard Minggu 1 dan 2 (6 Des) satu baris, ditambah 13 Des; jumlah kursi tetap 3
  assert.deepEqual(a.teams.map((t) => [t.team, t.events, t.seats]), [["Musik", 2, 3]]);
  assert.equal(summary.events, 2); // dua hari Minggu, bukan tiga ibadah
});

const mk = (p: string, day: string, eventId = day, ministry = "Keyboard"): LoadSeat => seat(p, eventId, `${day}T02:00:00.000Z`, "Musik", ministry);

test("jarak hari: selisih kalender dan geser tanggal", () => {
  assert.equal(dayGap("2026-12-06", "2026-12-13"), 7);
  assert.equal(dayGap("2026-12-30", "2027-01-02"), 3); // lintas tahun
  assert.equal(dayGap("2026-12-13", "2026-12-06"), -7);
  assert.equal(shiftDay("2026-12-06", -14), "2026-11-22");
  assert.equal(shiftDay("2026-12-30", 3), "2027-01-02");
});

test("tingkat menurut jarak: paling lama 7 hari tinggi, paling lama 14 hari sedang, selebihnya wajar", () => {
  assert.deepEqual(DEFAULT_LOAD_RULE, { highDays: 7, mediumDays: 14, busyVisits: 4, highVisits: 5 });
  assert.equal(levelOfGap(null), "WAJAR");
  assert.equal(levelOfGap(1), "TINGGI");
  assert.equal(levelOfGap(7), "TINGGI"); // tepat 7 hari = "7 hari sebelumnya sudah melayani"
  assert.equal(levelOfGap(8), "SEDANG");
  assert.equal(levelOfGap(14), "SEDANG");
  assert.equal(levelOfGap(15), "WAJAR");
  assert.equal(levelOfGap(10, { highDays: 10, mediumDays: 20 }), "TINGGI"); // aturan sendiri
  assert.equal(levelOfGap(0), "WAJAR"); // hari yang sama bukan beban
});

test("gapBefore: hanya tugas sebelum hari itu, yang terdekat dipakai", () => {
  const g = gapBefore("2026-12-13", ["2026-12-06", "2026-11-29", "2026-12-13", "2026-12-20"]);
  assert.deepEqual(g, { level: "TINGGI", gap: 7, previous: "2026-12-06" }); // 13 Des sendiri dan 20 Des (sesudah) tidak dihitung
  assert.deepEqual(gapBefore("2026-12-06", ["2026-12-13"]), { level: "WAJAR", gap: null, previous: null });
});

test("beban orang: yang melayani tiap pekan tinggi, tiap dua pekan sedang, tiap tiga pekan wajar", () => {
  const { rows, summary } = buildLoad([
    mk("a", "2026-12-06"), mk("a", "2026-12-13"), // 7 hari
    mk("b", "2026-12-06"), mk("b", "2026-12-20"), // 14 hari
    mk("c", "2026-12-06"), mk("c", "2026-12-27"), // 21 hari
    mk("d", "2026-12-06"), // sekali saja
  ], [{ id: "z", name: "Zed", ministries: ["Drum"] }]);
  const lv = (id: string) => rows.find((r) => r.personId === id)!.level;
  assert.equal(lv("a"), "TINGGI");
  assert.equal(lv("b"), "SEDANG");
  assert.equal(lv("c"), "WAJAR");
  assert.equal(lv("d"), "WAJAR");
  assert.equal(lv("z"), "BELUM");
  assert.equal(summary.high, 1);
  assert.equal(summary.medium, 1);
  assert.equal(summary.serving, 4);
  assert.equal(summary.idle, 1);
  assert.deepEqual(rows.find((r) => r.personId === "a")!.closest, { gap: 7, from: "2026-12-06", to: "2026-12-13" });
  assert.equal(rows.find((r) => r.personId === "d")!.closest, null);
});

test("tugas pertama di periode dibandingkan dengan tugas sebelum periode (prior)", () => {
  const seats = [mk("a", "2026-12-06"), mk("b", "2026-12-06")];
  const prior = new Map([["a", ["2026-11-29"]], ["b", ["2026-11-22"]]]); // a: 7 hari sebelumnya, b: 14 hari
  const { rows } = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, prior);
  assert.equal(rows.find((r) => r.personId === "a")!.level, "TINGGI");
  assert.equal(rows.find((r) => r.personId === "b")!.level, "SEDANG");
  assert.equal(rows.find((r) => r.personId === "a")!.services[0]!.gap, 7);
  // tanpa data sebelum periode tidak ada beban
  assert.equal(buildLoad(seats, []).rows[0]!.level, "WAJAR");
});

test("dua ibadah di hari yang sama (Minggu 1 dan 2) bukan beban; tingkat tertinggi dari semua hari tugas yang dipakai", () => {
  const { rows } = buildLoad([
    mk("a", "2026-12-06", "m1"), mk("a", "2026-12-06", "m2"), // satu hari
    mk("a", "2026-12-27", "m3"), // 21 hari kemudian
    mk("b", "2026-12-06", "m1"), mk("b", "2026-12-20", "m4"), mk("b", "2026-12-27", "m3"), // 14 lalu 7 hari: yang tertinggi menang
  ], []);
  assert.equal(rows.find((r) => r.personId === "a")!.level, "WAJAR");
  const b = rows.find((r) => r.personId === "b")!;
  assert.equal(b.level, "TINGGI");
  assert.deepEqual(b.services.map((x) => x.level), ["WAJAR", "SEDANG", "TINGGI"]); // tiap tugas membawa tingkatnya sendiri
});

test("urutan 'tingkat': tinggi, sedang, wajar, belum; seri jarak terdekat lalu jumlah ibadah", () => {
  const { rows } = buildLoad([
    mk("w", "2026-12-06"), mk("w", "2026-12-27"),
    mk("h", "2026-12-06"), mk("h", "2026-12-13"),
    mk("m", "2026-12-06"), mk("m", "2026-12-20"),
  ], [{ id: "z", name: "Zed", ministries: [] }], new Map(), "tingkat");
  assert.deepEqual(rows.map((r) => r.personId), ["h", "m", "w", "z"]);
});

test("petunjuk saat menyusun jadwal: tugas dalam 14 hari SEBELUM dan SESUDAH acara, tugas di hari yang sama diabaikan", () => {
  const sv = (day: string, title = "Ibadah Minggu 1", seat = "Keyboard") => ({ day, title, seat });
  const h = loadHint("2026-12-13", [sv("2026-12-06"), sv("2026-11-29"), sv("2026-12-13", "Ibadah Minggu 2"), sv("2026-12-20")]);
  assert.equal(h.level, "TINGGI");
  assert.equal(h.gap, 7);
  // 6 Des (7 hari lalu) dan 20 Des (7 hari lagi) sama dekat: yang sebelum dulu; 29 Nov (14 hari lalu) menyusul; hari yang sama tidak ikut
  assert.deepEqual(h.recent.map((x) => [x.day, x.ago]), [["2026-12-06", 7], ["2026-12-20", -7], ["2026-11-29", 14]]);
});

test("petunjuk: acara yang diedit lebih awal tetap kena beban dari tugas sesudahnya (termasuk draf)", () => {
  const sv = (day: string, draft = false) => ({ day, title: "Ibadah Minggu 1", seat: "Gitar", draft });
  const after = loadHint("2026-12-06", [sv("2026-12-10", true)]); // 4 hari lagi, masih draf
  assert.equal(after.level, "TINGGI");
  assert.equal(after.gap, 4);
  assert.equal(after.recent[0]!.ago, -4);
  assert.equal(after.recent[0]!.draft, true);
  assert.equal(loadHint("2026-12-06", [sv("2026-12-20")]).level, "SEDANG"); // 14 hari lagi
  assert.equal(loadHint("2026-12-06", [sv("2026-12-21")]).level, "WAJAR"); // 15 hari lagi
});

test("petunjuk: sedang pada 14 hari, wajar bila tidak ada tugas dalam 14 hari", () => {
  const sv = (day: string) => ({ day, title: "Ibadah Minggu 1", seat: "Gitar" });
  const mid = loadHint("2026-12-13", [sv("2026-11-29")]);
  assert.equal(mid.level, "SEDANG");
  assert.equal(mid.gap, 14);
  const none = loadHint("2026-12-13", [sv("2026-11-28")]); // 15 hari
  assert.equal(none.level, "WAJAR");
  assert.equal(none.gap, null);
  assert.deepEqual(none.recent, []);
  assert.equal(loadHint("2026-12-13", []).level, "WAJAR");
  // beberapa tugas: yang terdekat menentukan tingkat, daftar urut dari yang terdekat
  const many = loadHint("2026-12-13", [sv("2026-11-30"), sv("2026-12-10"), sv("2026-12-06")]);
  assert.equal(many.level, "TINGGI");
  assert.equal(many.gap, 3);
  assert.deepEqual(many.recent.map((x) => x.ago), [3, 7, 13]);
});

test("teks jarak: kemarin, hari lalu, besok, hari lagi", () => {
  assert.equal(agoText(1), "kemarin");
  assert.equal(agoText(7), "7 hari lalu");
  assert.equal(agoText(-1), "besok");
  assert.equal(agoText(-5), "5 hari lagi");
  const sv = (day: string) => ({ day, title: "Ibadah Minggu 1", seat: "Gitar" });
  assert.equal(hintText(loadHint("2026-12-13", [sv("2026-12-06")])), "Melayani 7 hari lalu.");
  assert.equal(hintText(loadHint("2026-12-13", [sv("2026-12-18")])), "Sudah dijadwalkan melayani 5 hari lagi.");
  assert.equal(hintText(loadHint("2026-12-13", [])), "Tidak ada tugas di sekitar acara ini.");
});

test("aturan hari bisa diatur: validasi dan kalimat", () => {
  assert.equal(isDefaultRule({ highDays: 7, mediumDays: 14, busyVisits: 4, highVisits: 5 }), true);
  assert.equal(isDefaultRule({ highDays: 5, mediumDays: 14, busyVisits: 4, highVisits: 5 }), false);
  assert.equal(loadRuleError({ highDays: 7, mediumDays: 14, busyVisits: 4, highVisits: 5 }), null);
  assert.equal(loadRuleError({ highDays: 1, mediumDays: 2, busyVisits: 4, highVisits: 5 }), null);
  assert.equal(loadRuleError({ highDays: 30, mediumDays: 60, busyVisits: 4, highVisits: 5 }), null);
  assert.notEqual(loadRuleError({ highDays: 0, mediumDays: 14, busyVisits: 4, highVisits: 5 }), null);
  assert.notEqual(loadRuleError({ highDays: 7, mediumDays: 61, busyVisits: 4, highVisits: 5 }), null);
  assert.notEqual(loadRuleError({ highDays: 14, mediumDays: 14, busyVisits: 4, highVisits: 5 }), null); // sedang harus lebih panjang
  assert.notEqual(loadRuleError({ highDays: 7.5, mediumDays: 14, busyVisits: 4, highVisits: 5 }), null);
  assert.equal(loadRuleText({ highDays: 7, mediumDays: 14 }), "bertugas lagi paling lama 7 hari setelah tugas sebelumnya = perlu jeda, paling lama 14 hari = jeda singkat");
  // hari ke gereja per 7 hari
  assert.equal(isDefaultRule({ highDays: 7, mediumDays: 14, busyVisits: 3, highVisits: 5 }), false);
  assert.equal(loadRuleError({ highDays: 7, mediumDays: 14, busyVisits: 3, highVisits: 4 }), null);
  assert.notEqual(loadRuleError({ highDays: 7, mediumDays: 14, busyVisits: 5, highVisits: 5 }), null); // perlu jeda harus lebih banyak
  assert.notEqual(loadRuleError({ highDays: 7, mediumDays: 14, busyVisits: 1, highVisits: 5 }), null);
  assert.notEqual(loadRuleError({ highDays: 7, mediumDays: 14, busyVisits: 4, highVisits: 8 }), null); // lebih dari 7 hari tidak mungkin dalam 7 hari
  assert.match(visitRuleText({ busyVisits: 4, highVisits: 5 }), /5 hari atau lebih dalam 7 hari = perlu jeda, 4 hari = jeda singkat/);
});

test("Ibadah Minggu 1 dan 2 di hari yang sama dengan kursi yang sama: satu baris rincian, bukan dua", () => {
  const s = (eventId: string, title: string, at: string, ministry: string): LoadSeat => ({ ...mk("a", "2026-12-20", eventId, ministry), unit: "minggu:2026-12-20", title, at });
  const { rows } = buildLoad([
    s("m1", "Ibadah Minggu I", "2026-12-20T00:00:00.000Z", "Drum"), s("m2", "Ibadah Minggu II", "2026-12-20T02:30:00.000Z", "Drum"),
    s("m1", "Ibadah Minggu I", "2026-12-20T00:00:00.000Z", "Keyboard"), // kursi lain, hanya di Minggu I
  ], []);
  const sv = rows[0]!.services;
  assert.equal(sv.length, 2);
  assert.deepEqual(sv.map((x) => `${x.title} | ${x.seat}`).sort(), ["Ibadah Minggu I & II | Drum", "Ibadah Minggu I | Keyboard"]);
  assert.equal(rows[0]!.seats, 3); // jumlah kursi tetap apa adanya
  assert.equal(rows[0]!.events, 1); // tetap satu ibadah
});

test("petunjuk: kursi yang sama di Minggu 1 dan 2 pada hari yang sama menjadi satu baris", () => {
  const sv = (title: string) => ({ day: "2026-12-06", title, seat: "Drum" });
  const h = loadHint("2026-12-13", [sv("Ibadah Minggu II"), sv("Ibadah Minggu I"), { day: "2026-12-06", title: "Ibadah Minggu I", seat: "Bass" }]);
  assert.deepEqual(h.recent.map((x) => `${x.title} | ${x.seat}`).sort(), ["Ibadah Minggu I & II | Drum", "Ibadah Minggu I | Bass"]);
  assert.equal(h.gap, 7);
});

const rehearsal = (p: string, day: string, n: number, name = p.toUpperCase()): LoadSeat =>
  ({ ...seat(p, `r${day}`, `${day}T11:00:00.000Z`, "Musik", "Latihan", name), kind: "LATIHAN" as const, unit: `latihan:${day}`, seat: "", title: `Latihan ${n} · Minggu I & II` });

test("latihan tidak dihitung sebagai ibadah, kursi, atau posisi", () => {
  const { rows, summary } = buildLoad([seat("a", "e1", "2026-12-20T02:00:00.000Z", "Musik", "Bass", "Ani"), rehearsal("a", "2026-12-17", 1, "Ani")], [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true);
  const r = rows[0]!;
  assert.equal(r.events, 1);
  assert.equal(r.rehearsals, 1);
  assert.equal(r.seats, 1);
  assert.equal(r.main, "Bass");
  assert.deepEqual(r.teams.map((t) => [t.team, t.events, t.seats]), [["Musik", 1, 1]]);
  assert.deepEqual(r.services.map((x) => x.kind), ["LATIHAN", "IBADAH"]);
  assert.equal(summary.events, 1);
  assert.equal(summary.rehearsals, 1);
});

test("pola normal latihan Kamis dan Sabtu sebelum ibadah Minggu = 3 hari ke gereja: tidak ditandai", () => {
  const seats = [rehearsal("a", "2026-12-17", 1), rehearsal("a", "2026-12-19", 2), seat("a", "e1", "2026-12-20T02:00:00.000Z", "Musik", "Bass")];
  const { rows } = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true);
  const r = rows[0]!;
  assert.equal(r.level, "WAJAR");
  assert.equal(r.closest, null); // jarak antar ibadah: hanya satu ibadah
  assert.deepEqual([r.busiest?.visits, r.busiest?.from, r.busiest?.to], [3, "2026-12-17", "2026-12-20"]);
  assert.deepEqual(r.services.map((x) => x.level), ["WAJAR", "WAJAR", "WAJAR"]);
  // jarak yang ditampilkan di garis waktu tetap ke hari ke gereja sebelumnya
  assert.deepEqual(r.services.map((x) => x.gap), [null, 2, 1]);
});

test("minggu Natal: 4 hari ke gereja dalam 7 hari = jeda singkat, 5 hari = perlu jeda, seluruh hari di jendela itu ikut diwarnai", () => {
  const run = (seats: LoadSeat[]) => buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true).rows[0]!;
  // satu ibadah (Natal 24 Des) dan tiga latihan di sekitarnya
  const base = [rehearsal("a", "2026-12-22", 1), rehearsal("a", "2026-12-23", 2), seat("a", "e1", "2026-12-24T12:00:00.000Z", "Musik", "Bass"), rehearsal("a", "2026-12-26", 3)];
  const four = run(base);
  assert.equal(four.level, "SEDANG");
  assert.equal(four.busiest?.visits, 4);
  assert.deepEqual(four.services.map((x) => x.level), ["SEDANG", "SEDANG", "SEDANG", "SEDANG"]);
  assert.equal(four.closest, null); // satu ibadah saja: aturan jarak tidak berlaku
  const five = run([...base, rehearsal("a", "2026-12-25", 4)]);
  assert.equal(five.level, "TINGGI");
  assert.equal(five.busiest?.visits, 5);
  // dua ibadah yang rapat (Natal 24 dan Minggu 27 = 3 hari) tetap perlu jeda menurut aturan jarak antar ibadah
  const both = run([seat("a", "e1", "2026-12-24T12:00:00.000Z", "Musik", "Bass"), seat("a", "e2", "2026-12-27T02:00:00.000Z", "Musik", "Bass"), rehearsal("a", "2026-12-26", 1)]);
  assert.equal(both.level, "TINGGI");
  assert.equal(both.closest?.gap, 3);
  assert.equal(both.busiest?.visits, 3);
});

test("tanpa pilihan latihan, aturan hari ke gereja tidak berlaku: hasilnya sama dengan aturan jarak lama", () => {
  const seats = [seat("a", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Bass"), seat("a", "e2", "2026-12-20T02:00:00.000Z", "Musik", "Bass")];
  const { rows } = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE);
  assert.equal(rows[0]!.level, "SEDANG");
  assert.equal(rows[0]!.busiest, null);
});

test("hari yang sama (latihan dan ibadah) dihitung satu kali datang; latihan sebelum periode ikut dihitung", () => {
  // periode mulai 27 Des; latihan sebelumnya 24, 25, 26 Des ikut mengisi jendela 7 hari
  const seats = [seat("a", "e1", "2026-12-27T02:00:00.000Z", "Musik", "Bass"), rehearsal("a", "2026-12-27", 4)];
  const prior = new Map([["a", ["2026-12-20"]]]);
  const priorR = new Map([["a", ["2026-12-24", "2026-12-25", "2026-12-26"]]]);
  const r = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, prior, priorR, true).rows[0]!;
  assert.equal(r.busiest?.visits, 4); // 24, 25, 26, 27 (20 Des sudah di luar 7 hari); 27 Des ibadah + latihan = 1 hari
  assert.equal(r.level, "TINGGI"); // jarak ibadah 20 → 27 = 7 hari = perlu jeda juga
  const light = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map([["a", ["2026-12-26"]]]), true).rows[0]!;
  assert.equal(light.level, "WAJAR");
  assert.equal(light.busiest, null); // hanya 2 hari: tidak perlu ditampilkan
});

test("jendela 7 hari bergulir: 7 hari dihitung, hari ke-8 tidak", () => {
  assert.equal(levelOfVisits(4, DEFAULT_LOAD_RULE), "SEDANG");
  assert.equal(levelOfVisits(5, DEFAULT_LOAD_RULE), "TINGGI");
  assert.equal(levelOfVisits(3, DEFAULT_LOAD_RULE), "WAJAR");
  const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-20"]; // 14 s.d. 20 = tepat 7 hari
  const inWindow = buildLoad(days.map((d, i) => rehearsal("a", d, i + 1)), [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true).rows[0]!;
  assert.equal(inWindow.busiest?.visits, 4);
  const outside = buildLoad(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-21"].map((d, i) => rehearsal("a", d, i + 1)), [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true).rows[0]!;
  assert.equal(outside.busiest?.visits, 3); // 21 Des sudah di luar jendela 14 Des
  assert.equal(outside.level, "WAJAR");
});

test("orang yang hanya punya latihan di periode ikut tampil dan terurut menurut ibadah plus latihan", () => {
  const { rows } = buildLoad([
    seat("b", "e1", "2026-12-06T02:00:00.000Z", "Musik", "Bass", "Budi"),
    rehearsal("a", "2026-12-02", 1), rehearsal("a", "2026-12-09", 2),
  ], [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true);
  const a = rows.find((r) => r.personId === "a")!;
  assert.equal(a.events, 0);
  assert.equal(a.rehearsals, 2);
  assert.equal(a.teams.length, 0);
  assert.equal(rows[0]!.personId, "a"); // 0 ibadah + 2 latihan lebih padat daripada 1 ibadah
});

test("merah karena jarak antar ibadah menampilkan jarak ibadah itu, bukan jarak ke latihan acaranya sendiri", () => {
  // Minggu 13 Des → Natal 18 Des = 5 hari (perlu jeda). Latihan Natal 15 Des tidak memicu merah; angka di baris Natal harus 5, bukan 3.
  const seats = [
    seat("a", "m", "2026-12-13T00:00:00.000Z", "Musik", "Sound", "Patrick"),
    rehearsal("a", "2026-12-15", 2, "Patrick"),
    seat("a", "n", "2026-12-18T12:00:00.000Z", "Musik", "Bass", "Patrick"),
  ];
  const r = buildLoad(seats, [], new Map(), "beban", DEFAULT_LOAD_RULE, new Map(), new Map(), true).rows[0]!;
  const natal = r.services.find((x) => x.eventId === "n")!;
  assert.equal(natal.level, "TINGGI");
  assert.equal(natal.gap, 5);
  const latihan = r.services.find((x) => x.kind === "LATIHAN")!;
  assert.equal(latihan.level, "WAJAR"); // latihan sendiri tidak merah
  assert.equal(r.closest?.gap, 5);
});
