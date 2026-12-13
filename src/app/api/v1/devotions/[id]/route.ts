import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { deleteDevotion, devotionBody, getDevotion, updateDevotion } from "@/lib/devotions";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await getDevotion(u, (await params).id));
});

export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await updateDevotion(u, (await params).id, devotionBody.parse(await req.json())));
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  return NextResponse.json(await deleteDevotion(u, (await params).id));
});
