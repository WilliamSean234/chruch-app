import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { listPendingProposals } from "@/lib/setlist";

/** Usulan lagu dari Liturgos/WL yang menunggu persetujuan (Penjadwal). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await listPendingProposals(u));
});
