import { z } from "zod";
import { prisma } from "./prisma";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { assertNotLocked } from "./eventStatusFlow";
import type { AuthUser } from "./rbac";
import { canManageStaff, peopleWithAccount } from "./staffAccess";
import { staffGroupOfTeam, staffPublishBlock, STAFF_GROUP_LABEL, type StaffGroup } from "./staffPublish";
import { seatName } from "./seatRules";
import { getEvent } from "./events";
import { audit } from "./audit";

export const groupParam = z.enum(["tki", "ebm"]).transform((g) => g.toUpperCase() as StaffGroup);

export type StaffPublishResult = { event: Awaited<ReturnType<typeof getEvent>>; warnings: string[] };

/** Terbitkan (publish = true) atau tarik ke draf (false) petugas satu kelompok. Tidak mengubah status acara. */
export async function setStaffPublished(u: AuthUser, eventId: string, group: StaffGroup, publish: boolean): Promise<StaffPublishResult> {
  const e = await prisma.event.findFirst({ where: { id: eventId, tenantId: u.tenantId, deletedAt: null, kind: "IBADAH" } });
  if (!e) throw notFound("Acara");
  if (e.status === "CANCELLED") throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(e.startsAt);
  if (!(await canManageStaff(u, group))) throw forbidden(group === "EBM" ? "Petugas EBM diterbitkan oleh Admin Tim Petugas EBM." : "Petugas ini diterbitkan oleh pengatur acara di kelompok TKI.");
  const flag = group === "EBM" ? "staffEbmAt" : "staffTkiAt";
  const already = !!e[flag];
  const warnings: string[] = [];
  if (publish && already) throw conflict(`Petugas ${STAFF_GROUP_LABEL[group]} sudah terbit.`);
  if (!publish && !already) throw conflict(`Petugas ${STAFF_GROUP_LABEL[group]} masih draf.`);
  if (publish) {
    const seats = (await prisma.eventAssignment.findMany({
      where: { eventId, tenantId: u.tenantId },
      select: { personId: true, response: true, slotNo: true, ministryId: true, ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } }, person: { select: { name: true } } },
    })).filter((s) => staffGroupOfTeam(s.ministry.teamType) === group);
    const all = await prisma.eventAssignment.findMany({ where: { eventId }, select: { ministryId: true } });
    const label = (s: (typeof seats)[number]) => (s.slotNo > 1 || all.filter((x) => x.ministryId === s.ministryId).length > 1 ? `${seatName(s.ministry, s.ministry.teamType)} ${s.slotNo}` : seatName(s.ministry, s.ministry.teamType));
    const filled = seats.filter((s) => s.personId);
    const block = staffPublishBlock(filled.map((s) => ({ label: label(s), response: s.response, personName: s.person?.name ?? null })));
    if (block) throw conflict(block);
    const empty = seats.length - filled.length;
    if (empty) warnings.push(`Masih ada ${empty} kursi ${STAFF_GROUP_LABEL[group]} yang belum terisi.`);
    const accounts = await peopleWithAccount(u.tenantId, filled.map((s) => s.personId!));
    const unanswered = filled.filter((s) => accounts.has(s.personId!) && !s.response).length;
    if (unanswered) warnings.push(`${unanswered} petugas belum menjawab bersedia atau tidak.`);
  } else {
    // ditarik ke draf: jawaban petugas kelompok ini dikosongkan supaya mereka ditanya lagi
    const mine = (await prisma.eventAssignment.findMany({ where: { eventId, tenantId: u.tenantId }, select: { id: true, ministry: { select: { teamType: { select: { name: true, eventId: true } } } } } }))
      .filter((s) => staffGroupOfTeam(s.ministry.teamType) === group).map((s) => s.id);
    if (mine.length) await prisma.eventAssignment.updateMany({ where: { id: { in: mine } }, data: { response: null, respondedAt: null } });
  }
  await prisma.event.update({ where: { id: eventId }, data: { [flag]: publish ? new Date() : null } });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: publish ? "event.staff.publish" : "event.staff.unpublish", entity: "Event", entityId: eventId, payload: { group } });
  return { event: await getEvent(u.tenantId, eventId, u), warnings };
}

export const respondBody = z.object({ response: z.enum(["ACCEPTED", "DECLINED"]).nullable() });

/** Petugas (yang punya akun) menjawab bersedia atau tidak untuk kursinya, selama petugas kelompoknya masih draf. null = hapus jawaban. */
export async function respondToSeat(u: AuthUser, assignmentId: string, response: "ACCEPTED" | "DECLINED" | null) {
  if (!u.personId) throw forbidden("Akun ini belum dihubungkan ke data orang.");
  const seat = await prisma.eventAssignment.findFirst({
    where: { id: assignmentId, tenantId: u.tenantId },
    include: { event: true, ministry: { select: { teamType: { select: { name: true, eventId: true } } } } },
  });
  if (!seat || seat.personId !== u.personId) throw notFound("Tugas");
  const ev = seat.event;
  if (ev.deletedAt || ev.kind !== "IBADAH" || ev.status !== "PUBLISHED") throw notFound("Tugas");
  if (ev.endsAt.getTime() < Date.now()) throw conflict("Acara ini sudah selesai.");
  const group = staffGroupOfTeam(seat.ministry.teamType);
  if (group === "EBM" ? ev.staffEbmAt : ev.staffTkiAt) throw badRequest("Petugas ini sudah diterbitkan.");
  await prisma.eventAssignment.update({ where: { id: seat.id }, data: { response, respondedAt: response ? new Date() : null } });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "seat.respond", entity: "EventAssignment", entityId: seat.id, payload: { response } });
  return { assignmentId: seat.id, response };
}
