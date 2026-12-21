import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { churchProfileBody, getChurchProfile, updateChurchProfile } from "@/lib/church";

export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  await requireSettingsTab(u, "profil");
  return NextResponse.json(await getChurchProfile(u.tenantId));
});

export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await updateChurchProfile(u, churchProfileBody.parse(await req.json())));
});
