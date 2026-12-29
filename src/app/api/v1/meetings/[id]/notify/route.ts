import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { meetingNotifyInfo, notifyMeetingNow } from "@/lib/meetingNotifyNow";

type Ctx = { params: Promise<{ id: string }> };

/** Beri tahu peserta rapat yang sudah terbit sekarang. Hanya yang berhak mengubah rapat. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await notifyMeetingNow(u, (await params).id));
});

/** Jumlah peserta yang bisa dijangkau, untuk dialog Beri tahu peserta. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await meetingNotifyInfo(u, (await params).id));
});
