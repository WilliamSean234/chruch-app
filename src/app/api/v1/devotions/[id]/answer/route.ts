import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { saveAnswer } from "@/lib/devotions";

type Ctx = { params: Promise<{ id: string }> };

/** Simpan jawaban refleksi saya: satu pilihan (choice) atau jawaban sendiri (text). Keduanya kosong = hapus jawaban. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  const b = z.object({ choice: z.string().max(200).nullable().optional(), text: z.string().max(2000).nullable().optional() }).parse(await req.json().catch(() => ({})));
  return NextResponse.json(await saveAnswer(u, (await params).id, b));
});
