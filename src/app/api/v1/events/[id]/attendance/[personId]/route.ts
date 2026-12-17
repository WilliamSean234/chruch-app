import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { undoCheckIn } from "@/lib/attendance";

type Ctx = { params: Promise<{ id: string; personId: string }> };

/** Batalkan tanda hadir. */
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  const { id, personId } = await params;
  return NextResponse.json(await undoCheckIn(u, id, personId));
});
