import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { publishMany, publishManyBody } from "@/lib/publishMonth";

/** Terbitkan banyak acara draf sekaligus (pilihan penjadwal untuk satu bulan). */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "event.publish");
  const { ids } = publishManyBody.parse(await req.json().catch(() => ({})));
  return NextResponse.json(await publishMany(u, ids));
});
