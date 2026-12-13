import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { createDevotion, devotionBody, listLive } from "@/lib/devotions";

/** Renungan yang sudah tayang untuk semua pengguna: ?before=<waktu tayang terakhir>&limit=&theme=<id tema>. */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const q = new URL(req.url).searchParams;
  return NextResponse.json(await listLive(u, { before: q.get("before") ?? undefined, themeId: q.get("theme") ?? undefined, limit: Number(q.get("limit")) || undefined }));
});

/** Tulis renungan. Hanya Penulis Renungan dan Superadmin (izin devotion.write, diperiksa di createDevotion). */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await createDevotion(u, devotionBody.parse(await req.json())), { status: 201 });
});
