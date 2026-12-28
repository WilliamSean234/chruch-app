import { NextResponse } from "next/server";
import { handle, forbidden } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { ownedEventIds } from "@/lib/committee";
import { publishMany, publishManyBody } from "@/lib/publishMonth";

/** Terbitkan banyak acara draf sekaligus (pilihan penjadwal untuk satu bulan). */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  if (!can(u, "event.publish") && !(await ownedEventIds(u)).length) throw forbidden(); // Penjadwal, atau anggota kelompok yang mengurus acara (dicek lagi per acara)
  const { ids, staffTki } = publishManyBody.parse(await req.json().catch(() => ({})));
  return NextResponse.json(await publishMany(u, ids, { staffTki }));
});
