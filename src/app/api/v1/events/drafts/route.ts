import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { draftsOfMonth, monthQuery } from "@/lib/publishMonth";

/** Acara draf pada satu bulan, bahan dialog "Terbitkan jadwal bulan ini". */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "event.publish");
  const { month } = monthQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json({ items: await draftsOfMonth(u, month) });
});
