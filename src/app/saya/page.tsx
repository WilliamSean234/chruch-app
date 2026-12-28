import AppShell, { currentUser } from "@/components/AppShell";
import MySchedule, { type ScheduleRow } from "@/components/saya/MySchedule";
import { mySchedule } from "@/lib/calendar";
import { parseSayaFocus } from "@/lib/notifyLinks";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/rbac";
import { mergeTwinRehearsalRows, rehearsalTitle } from "@/lib/scheduleRows";
import { dayLong, MONTHS_AHEAD, MONTHS_BACK, ymd } from "@/lib/ui";

export default async function SayaPage({ searchParams }: { searchParams: Promise<{ acara?: string; tab?: string }> }) {
  const sp = await searchParams;
  const u = await currentUser();
  requirePermission(u, "schedule.read-own");
  const now = new Date();
  // Memuat beberapa bulan ke belakang dan ke depan supaya pilihan "Bulan" bisa menampilkan jadwal bulan mana pun di rentang itu.
  const cur = ymd(now);
  const y = Number(cur.slice(0, 4)), m = Number(cur.slice(5, 7)) - 1;
  const from = new Date(Date.UTC(y, m - MONTHS_BACK, 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(y, m + MONTHS_AHEAD + 1, 0)).toISOString().slice(0, 10);
  const r = await mySchedule(u, { from, to });
  const person = u.personId ? await prisma.person.findUnique({ where: { id: u.personId }, select: { name: true } }) : null;
  const note = "note" in r ? (r as { note?: string }).note : undefined;

  const rows: ScheduleRow[] = [];
  for (const it of r.items) {
    rows.push({
      key: `e-${it.eventId}`, kind: "SERVICE", eventId: it.eventId, title: it.title, colorKey: it.colorKey, startsAt: it.startsAt, endsAt: it.endsAt, room: it.room,
      role: it.role, status: it.status, rehearsalRequired: it.rehearsalRequired, canAttend: it.canAttend, attendanceMode: it.attendanceMode,
      assignmentId: it.assignmentId, canSwap: it.canSwap, swap: it.swap, staffDraft: it.staffDraft, response: it.response,
    });
    for (const h of it.staffDraft ? [] : it.rehearsals) { // latihan baru tampil setelah petugasnya terbit
      rows.push({
        key: `r-${h.id}`, kind: "REHEARSAL", sessionId: h.id, eventId: it.eventId, number: h.seq, teamLabel: h.teamLabel, rehKind: h.rehKind, participantIds: h.participantIds, resultNote: h.resultNote, canWriteResult: h.canWriteResult, title: rehearsalTitle(h.seq, it.title, it.startsAt, h.teamLabel, h.rehKind), startsAt: h.startsAt, endsAt: h.endsAt, room: h.room,
        role: it.role, status: it.status, rehearsalRequired: true, canAttend: false, attendanceMode: it.attendanceMode, note: h.note ?? undefined,
        events: [{ id: it.eventId, title: it.title, startsAt: it.startsAt, endsAt: it.endsAt, status: it.status }],
      });
    }
  }
  // rapat kelompok yang saya ikuti dan saya diundang: dibuka ke halaman rapatnya
  for (const m of r.meetings) {
    rows.push({
      key: `m-${m.eventId}`, kind: "MEETING", eventId: m.eventId, title: m.title, startsAt: m.startsAt, endsAt: m.endsAt, room: m.room,
      role: "Rapat", status: "PUBLISHED", rehearsalRequired: false, canAttend: false, attendanceMode: "COUNT", note: m.fullMeeting ? undefined : "Hanya jadwal",
    });
  }
  // acara yang dikhususkan untuk komunitas saya (mis. Fellowship Pemuda): tampil tanpa harus ditugaskan
  for (const c of r.communityEvents) {
    rows.push({
      key: `c-${c.eventId}`, kind: "COMMUNITY", eventId: c.eventId, title: c.title, colorKey: c.colorKey, startsAt: c.startsAt, endsAt: c.endsAt, room: c.room,
      role: "Komunitas", status: c.status, rehearsalRequired: false, canAttend: false, attendanceMode: "COUNT", note: c.communities.length ? `Khusus ${c.communities.join(", ")}` : undefined,
    });
  }
  rows.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const merged = mergeTwinRehearsalRows(rows); // latihan Ibadah Minggu 1 dan 2 yang sama tampil satu baris

  const first = (person?.name ?? "").split(/\s+/)[0] || "";
  return (
    <AppShell active="saya" title={first ? `Halo, ${first}` : "Jadwal saya"} subtitle={dayLong(now)}>
      <MySchedule rows={merged} note={note} nowIso={now.toISOString()} myPersonId={u.personId} focus={parseSayaFocus(sp.acara, sp.tab)} />
    </AppShell>
  );
}
