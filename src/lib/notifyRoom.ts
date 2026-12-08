import { prisma } from "./prisma";
import { notifyUsers } from "./notify";
import { localParts, zonedToUtc } from "./time";
import { dayShort, hm } from "./ui";
import { addDaysYmd, limitedList } from "./notifyText";
import { loanLabel } from "./roomLoanRules";

/**
 * Notifikasi peminjaman ruangan untuk Admin Ruangan (dan Superadmin, yang juga bisa mencatat peminjaman):
 * pengingat sore sebelum hari peminjaman, dan kabar bila rekannya mencatat, mengubah, atau membatalkan peminjaman.
 */

/** Akun aktif pengelola ruangan: Admin Ruangan dan Superadmin. `except` = akun yang tidak perlu diberi tahu (pelaku perubahan). */
export async function roomUserIds(tenantId: string, except?: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { tenantId, isActive: true, deletedAt: null, ...(except ? { id: { not: except } } : {}), roles: { some: { role: { OR: [{ code: "ADMIN_RUANGAN" }, { isSuperadmin: true }] } } } },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

const span = (a: Date, b: Date) => `${hm(a)}–${hm(b)}`;

/** Pengingat H-1: satu pesan gabungan berisi semua peminjaman besok. Tidak ada peminjaman = tidak ada pesan. */
export async function remindTomorrowRoomLoans(tenantId: string, now = new Date()) {
  const tomorrow = addDaysYmd(localParts(now).date, 1);
  const loans = await prisma.roomLoan.findMany({
    where: { tenantId, deletedAt: null, startsAt: { gte: zonedToUtc(tomorrow, "00:00"), lt: zonedToUtc(addDaysYmd(tomorrow, 1), "00:00") } },
    orderBy: { startsAt: "asc" },
    select: { roomId: true, startsAt: true, endsAt: true, groupName: true, purpose: true },
  });
  const out = { loans: loans.length, recipients: 0, sent: 0 };
  if (!loans.length) return out;
  const rooms = await prisma.room.findMany({ where: { tenantId, id: { in: [...new Set(loans.map((l) => l.roomId))] } }, select: { id: true, name: true } });
  const name = new Map(rooms.map((r) => [r.id, r.name]));
  const users = await roomUserIds(tenantId);
  out.recipients = users.length;
  const r = await notifyUsers(tenantId, users, {
    kind: "RUANGAN_H1", dedupeKey: `h1:ruangan:${tomorrow}`, url: "/ruangan",
    title: loans.length === 1 ? "Besok ada 1 peminjaman ruangan" : `Besok ada ${loans.length} peminjaman ruangan`,
    body: `${dayShort(zonedToUtc(tomorrow, "12:00"))}: ${limitedList(loans.map((l) => `${span(l.startsAt, l.endsAt)} ${name.get(l.roomId) ?? "Ruangan"} · ${loanLabel(l.purpose, l.groupName)}`), 3)}.`,
  });
  out.sent = r.sent.length;
  return out;
}

/** Kabar ke pengelola ruangan lain bahwa seorang rekan baru mencatat, mengubah, atau membatalkan peminjaman. */
export async function notifyLoanChange(tenantId: string, actorUserId: string, a: { action: "catat" | "ubah" | "batal"; loanId: string; room: string; startsAt: Date; endsAt: Date; purpose: string; groupName: string; borrower: string }) {
  const [users, actor] = await Promise.all([
    roomUserIds(tenantId, actorUserId),
    prisma.user.findUnique({ where: { id: actorUserId }, select: { email: true, person: { select: { name: true } } } }),
  ]);
  if (!users.length) return;
  const who = actor?.person?.name ?? actor?.email ?? "Rekan Anda";
  const verb = a.action === "catat" ? "mencatat peminjaman" : a.action === "ubah" ? "mengubah peminjaman" : "membatalkan peminjaman";
  await notifyUsers(tenantId, users, {
    kind: "RUANGAN_CATAT", dedupeKey: `ruangan:${a.loanId}:${a.action}:${Date.now()}`, url: "/ruangan",
    title: a.action === "catat" ? "Peminjaman ruangan baru" : a.action === "ubah" ? "Peminjaman ruangan diubah" : "Peminjaman ruangan dibatalkan",
    body: `${who} ${verb}: ${a.room} · ${dayShort(a.startsAt)} ${span(a.startsAt, a.endsAt)} · ${loanLabel(a.purpose, a.groupName)}, peminjam ${a.borrower}.`,
  });
}
