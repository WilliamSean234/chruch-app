import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { setReminderDays } from "@/lib/songLibrary";
import { audit } from "@/lib/audit";

/** Atur pengingat untuk Liturgos/WL yang belum mengajukan lagu: sekian hari sebelum acara, atau kosong untuk mematikan (Penjadwal). */
export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const { days } = z.object({ days: z.number().nullable() }).parse(await req.json());
  const saved = await setReminderDays(u, days);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.reminder", entity: "Tenant", entityId: u.tenantId, payload: { days: saved } });
  return NextResponse.json({ days: saved });
});
