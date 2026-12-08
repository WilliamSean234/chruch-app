import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { loadRuleBody, setLoadRule } from "@/lib/loadRule";

export const dynamic = "force-dynamic";

/** Ubah jumlah hari untuk beban tinggi dan sedang (atau kembalikan ke bawaan dengan {"reset":true}). Hanya Superadmin dan Penjadwal. */
export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await setLoadRule(u, loadRuleBody.parse(await req.json())));
});
