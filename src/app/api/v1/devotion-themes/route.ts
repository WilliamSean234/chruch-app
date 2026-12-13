import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { createTheme, listThemes, themeBody } from "@/lib/devotionThemes";

/** Tema renungan. Penulis melihat semua; pembaca hanya yang sudah punya renungan tayang. */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json({ items: await listThemes(u) });
});

export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await createTheme(u, themeBody.parse(await req.json())), { status: 201 });
});
