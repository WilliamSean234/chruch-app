import { NextResponse } from "next/server";
import { handle, forbidden } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { ownedEventIds } from "@/lib/committee";
import { draftsOfMonth, monthQuery } from "@/lib/publishMonth";

/** Acara draf pada satu bulan, bahan dialog "Terbitkan jadwal bulan ini". */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  if (!can(u, "event.publish") && !(await ownedEventIds(u)).length) throw forbidden(); // Penjadwal, atau anggota kelompok yang mengurus acara (dicek lagi per acara)
  const { month } = monthQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json({ items: await draftsOfMonth(u, month) });
});
