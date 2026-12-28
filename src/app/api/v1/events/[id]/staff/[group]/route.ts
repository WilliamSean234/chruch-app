import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { groupParam, setStaffPublished } from "@/lib/staffStatus";

type Ctx = { params: Promise<{ id: string; group: string }> };

/** Terbitkan atau tarik ke draf petugas satu kelompok (tki | ebm). Body: { publish: boolean }. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, group } = await params;
  const u = await requireEventUser(req, id);
  const { publish } = z.object({ publish: z.boolean() }).parse(await req.json().catch(() => ({})));
  return NextResponse.json(await setStaffPublished(u, id, groupParam.parse(group), publish));
});
