import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { markRead } from "@/lib/devotions";

type Ctx = { params: Promise<{ id: string }> };

/** Tandai renungan sudah dibaca (read: true, bawaan) atau belum dibaca (read: false). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  const b = z.object({ read: z.boolean().default(true) }).parse(await req.json().catch(() => ({})));
  return NextResponse.json(await markRead(u, (await params).id, b.read));
});
