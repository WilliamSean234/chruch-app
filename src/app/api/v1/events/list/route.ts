import { NextResponse } from "next/server";
import { handle, forbidden } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { can, canSeeDraftEvents } from "@/lib/rbac";
import { eventListQuery, listEvents } from "@/lib/events";
import { committeeEventIds } from "@/lib/committee";
import { ebmMemberTeamIds } from "@/lib/ebmAccess";

/**
 * Daftar acara untuk halaman Jadwal acara (berhalaman, dengan filter). Untuk yang boleh menjadwalkan; orang EBM melihat acara yang sudah terbit;
 * panitia melihat acara yang mereka urus (termasuk drafnya), atau juga semua acara terbit bila ia orang EBM.
 */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const q = eventListQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  if (!can(u, "event.write") && !can(u, "assignment.write")) {
    const ids = await committeeEventIds(u);
    const ebm = (await ebmMemberTeamIds(u)).length > 0;
    if (!ids.length && !ebm) throw forbidden();
    return NextResponse.json(await listEvents(u.tenantId, q, false, false, { ids, only: !ebm }));
  }
  return NextResponse.json(await listEvents(u.tenantId, q, canSeeDraftEvents(u), can(u, "event.write")));
});
