import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { deleteTheme, themeBody, updateTheme } from "@/lib/devotionThemes";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await updateTheme(u, (await params).id, themeBody.parse(await req.json())));
});

/** Hapus tema; renungan di dalamnya menjadi renungan biasa. */
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await deleteTheme(u, (await params).id));
});
