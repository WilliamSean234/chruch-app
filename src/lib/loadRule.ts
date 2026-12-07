import { z } from "zod";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { ApiError, notFound } from "./errors";
import { can, requirePermission, type AuthUser } from "./rbac";
import { DEFAULT_HEAVY_RULE, heavyRuleError, isDefaultRule, type HeavyRule, type HeavyRuleInfo } from "./loadStats";

/** Batas "beban tinggi" di statistik beban pelayan, disimpan per gereja. Kosong = angka bawaan. Yang boleh mengubah: Superadmin dan Penjadwal (event.write). */

export const heavyRuleBody = z.union([
  z.object({ reset: z.literal(true) }),
  z.object({ min: z.number().int(), factor: z.number() }),
]);

export const canEditHeavyRule = (u: AuthUser): boolean => can(u, "event.write");

const info = (r: HeavyRule): HeavyRuleInfo => ({ ...r, isDefault: isDefaultRule(r) });

/** Angka yang berlaku untuk gereja ini; bagian yang kosong atau rusak memakai bawaan. */
export function ruleOf(t: { loadHeavyMin: number | null; loadHeavyFactor: number | null } | null): HeavyRule {
  const r: HeavyRule = { min: t?.loadHeavyMin ?? DEFAULT_HEAVY_RULE.min, factor: t?.loadHeavyFactor ?? DEFAULT_HEAVY_RULE.factor };
  return heavyRuleError(r) ? DEFAULT_HEAVY_RULE : r;
}

export async function getHeavyRule(tenantId: string): Promise<HeavyRuleInfo> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { loadHeavyMin: true, loadHeavyFactor: true } });
  return info(ruleOf(t));
}

export async function setHeavyRule(u: AuthUser, body: z.infer<typeof heavyRuleBody>): Promise<HeavyRuleInfo> {
  requirePermission(u, "event.write");
  const before = await getHeavyRule(u.tenantId);
  const next: HeavyRule = "reset" in body ? DEFAULT_HEAVY_RULE : { min: body.min, factor: body.factor };
  const bad = heavyRuleError(next);
  if (bad) throw new ApiError(422, "VALIDATION", bad);
  const res = await prisma.tenant.updateMany({
    where: { id: u.tenantId, deletedAt: null },
    // sama dengan bawaan = simpan kosong, supaya bila bawaan nanti berubah gereja ini ikut
    data: isDefaultRule(next) ? { loadHeavyMin: null, loadHeavyFactor: null } : { loadHeavyMin: next.min, loadHeavyFactor: next.factor },
  });
  if (res.count === 0) throw notFound("Gereja");
  await audit({
    tenantId: u.tenantId, userId: u.userId, action: "report.load.rule", entity: "Tenant", entityId: u.tenantId,
    payload: { sebelum: `${before.min} ibadah, ${before.factor}x`, sesudah: `${next.min} ibadah, ${next.factor}x` },
  });
  return info(next);
}
