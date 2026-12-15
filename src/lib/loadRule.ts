import { z } from "zod";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { ApiError, notFound } from "./errors";
import { can, requirePermission, type AuthUser } from "./rbac";
import { DEFAULT_LOAD_RULE, isDefaultRule, loadRuleError, VISIT_WINDOW, type LoadRule, type LoadRuleInfo } from "./loadStats";

/**
 * Batas tingkat beban pelayan menurut jarak hari, disimpan per gereja. Kosong = bawaan (7 hari = tinggi, 14 hari = sedang; 5 hari ke gereja dalam 7 hari = tinggi, 4 hari = sedang).
 * Yang boleh mengubah: Superadmin dan Penjadwal (event.write).
 */
export const loadRuleBody = z.union([
  z.object({ reset: z.literal(true) }),
  // hari ke gereja (busyVisits, highVisits) boleh tidak dikirim: dipakai angka yang berlaku sekarang
  z.object({ highDays: z.number().int(), mediumDays: z.number().int(), busyVisits: z.number().int().optional(), highVisits: z.number().int().optional() }),
]);

export const canEditLoadRule = (u: AuthUser): boolean => can(u, "event.write");

const info = (r: LoadRule): LoadRuleInfo => ({ ...r, isDefault: isDefaultRule(r) });

/** Angka yang berlaku untuk gereja ini; bagian yang kosong atau rusak memakai bawaan. */
export function ruleOf(t: { loadHighDays: number | null; loadMediumDays: number | null; loadBusyVisits?: number | null; loadHighVisits?: number | null } | null): LoadRule {
  const r: LoadRule = {
    highDays: t?.loadHighDays ?? DEFAULT_LOAD_RULE.highDays, mediumDays: t?.loadMediumDays ?? DEFAULT_LOAD_RULE.mediumDays,
    busyVisits: t?.loadBusyVisits ?? DEFAULT_LOAD_RULE.busyVisits, highVisits: t?.loadHighVisits ?? DEFAULT_LOAD_RULE.highVisits,
  };
  return loadRuleError(r) ? DEFAULT_LOAD_RULE : r;
}

export async function getLoadRule(tenantId: string): Promise<LoadRuleInfo> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { loadHighDays: true, loadMediumDays: true, loadBusyVisits: true, loadHighVisits: true } });
  return info(ruleOf(t));
}

export async function setLoadRule(u: AuthUser, body: z.infer<typeof loadRuleBody>): Promise<LoadRuleInfo> {
  requirePermission(u, "event.write");
  const before = await getLoadRule(u.tenantId);
  const next: LoadRule = "reset" in body ? DEFAULT_LOAD_RULE : { highDays: body.highDays, mediumDays: body.mediumDays, busyVisits: body.busyVisits ?? before.busyVisits, highVisits: body.highVisits ?? before.highVisits };
  const bad = loadRuleError(next);
  if (bad) throw new ApiError(422, "VALIDATION", bad);
  const res = await prisma.tenant.updateMany({
    where: { id: u.tenantId, deletedAt: null },
    // sama dengan bawaan = simpan kosong, supaya bila bawaan nanti berubah gereja ini ikut
    data: isDefaultRule(next)
      ? { loadHighDays: null, loadMediumDays: null, loadBusyVisits: null, loadHighVisits: null }
      : { loadHighDays: next.highDays, loadMediumDays: next.mediumDays, loadBusyVisits: next.busyVisits, loadHighVisits: next.highVisits },
  });
  if (res.count === 0) throw notFound("Gereja");
  await audit({
    tenantId: u.tenantId, userId: u.userId, action: "report.load.rule", entity: "Tenant", entityId: u.tenantId,
    payload: {
      sebelum: `tinggi ${before.highDays} hari, sedang ${before.mediumDays} hari; ke gereja padat ${before.busyVisits} hari, perlu jeda ${before.highVisits} hari dalam ${VISIT_WINDOW} hari`,
      sesudah: `tinggi ${next.highDays} hari, sedang ${next.mediumDays} hari; ke gereja padat ${next.busyVisits} hari, perlu jeda ${next.highVisits} hari dalam ${VISIT_WINDOW} hari`,
    },
  });
  return info(next);
}
