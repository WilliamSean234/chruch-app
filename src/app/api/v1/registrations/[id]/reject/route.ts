import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { rejectBody, rejectRegistration } from "@/lib/registrations";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  await requireSettingsTab(u, "daftar");
  const { id } = await params;
  const raw = await req.json().catch(() => ({}));
  return NextResponse.json(await rejectRegistration(u, id, rejectBody.parse(raw)));
});
