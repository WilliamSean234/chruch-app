import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { suggestForSeat } from "@/lib/assignments";

type Ctx = { params: Promise<{ id: string; assignmentId: string }> };

const query = z.object({ search: z.string().optional(), includeOthers: z.enum(["true", "false"]).default("false") });

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read"); // hak sebenarnya diperiksa di server per kursi: assignment.write, atau Admin Tim Petugas EBM untuk tim EBM
  const { id, assignmentId } = await params;
  const q = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json(await suggestForSeat(u, id, assignmentId, { search: q.search, includeOthers: q.includeOthers === "true" }));
});
