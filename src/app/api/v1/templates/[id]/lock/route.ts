import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { setTemplateLock } from "@/lib/templates";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Kunci atau buka kunci template. Hanya Superadmin. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "template.write");
  const { id } = await params;
  const { locked } = z.object({ locked: z.boolean() }).parse(await req.json());
  const t = await setTemplateLock(u, id, locked);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: locked ? "template.lock" : "template.unlock", entity: "EventTemplate", entityId: id, payload: { name: t.name } });
  return NextResponse.json(t);
});
