import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { publishPreview } from "@/lib/eventStatus";

type Ctx = { params: Promise<{ id: string }> };

/** Bahan dialog Terbitkan: ibadah pasangan yang masih draf dan perbedaan susunannya. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.publish");
  const { id } = await params;
  return NextResponse.json(await publishPreview(u, id));
});
