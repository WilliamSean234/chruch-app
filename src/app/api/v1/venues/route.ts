import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { listVenues } from "@/lib/venue";

/** Tempat di luar gereja yang pernah dipakai acara (saran saat mengetik nama tempat). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json({ items: await listVenues(u.tenantId) });
});
