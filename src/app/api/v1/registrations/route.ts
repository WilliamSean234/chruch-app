import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { listRegistrations, registrationQuery } from "@/lib/registrations";

export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  await requireSettingsTab(u, "daftar");
  const q = registrationQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json(await listRegistrations(u, q));
});
