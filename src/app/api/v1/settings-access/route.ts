import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { accessBody, isOwnerUser, listRoleAccess, setRoleAccess } from "@/lib/settingsAccess";
import { forbidden } from "@/lib/errors";

/** Akses tab Pengaturan per role. Hanya Superadmin utama yang melihat dan mengubahnya. */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  if (!(await isOwnerUser(u))) throw forbidden("Hanya Superadmin utama yang boleh mengatur akses tab Pengaturan.");
  return NextResponse.json({ access: await listRoleAccess(u.tenantId) });
});

export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await setRoleAccess(u, accessBody.parse(await req.json())));
});
