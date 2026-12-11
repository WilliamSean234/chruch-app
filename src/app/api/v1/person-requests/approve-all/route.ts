import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { approveAllPersonRequests } from "@/lib/personRequests";

/** Setujui semua pengajuan yang menunggu. Yang gagal (mis. nama kembar) tetap menunggu dan dilaporkan di jawaban. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await approveAllPersonRequests(u));
});
