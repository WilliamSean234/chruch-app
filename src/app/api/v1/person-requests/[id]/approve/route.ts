import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { approveBody, approvePersonRequest } from "@/lib/personRequests";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  return NextResponse.json(await approvePersonRequest(u, id, approveBody.parse(body)), { status: 201 });
});
