import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { respondBody, respondToSeat } from "@/lib/staffStatus";

type Ctx = { params: Promise<{ assignmentId: string }> };

/** Petugas menjawab bersedia atau tidak untuk kursinya sendiri saat petugas masih draf. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  const { response } = respondBody.parse(await req.json().catch(() => ({})));
  return NextResponse.json(await respondToSeat(u, (await params).assignmentId, response));
});
