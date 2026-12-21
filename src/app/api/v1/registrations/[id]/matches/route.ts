import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { suggestPersons } from "@/lib/registrations";

type Ctx = { params: Promise<{ id: string }> };

/** Orang yang belum punya akun dan namanya mirip dengan nama pendaftar. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  await requireSettingsTab(u, "daftar");
  const { id } = await params;
  return NextResponse.json(await suggestPersons(u, id));
});
