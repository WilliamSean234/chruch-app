import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { heavyRuleBody, setHeavyRule } from "@/lib/loadRule";

export const dynamic = "force-dynamic";

/** Ubah batas beban tinggi (atau kembalikan ke bawaan dengan {"reset":true}). Hanya Superadmin dan Penjadwal. */
export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await setHeavyRule(u, heavyRuleBody.parse(await req.json())));
});
