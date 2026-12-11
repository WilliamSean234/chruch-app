import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { listPersonRequests, listQuery, submitBody, submitPersonRequest } from "@/lib/personRequests";

/** Peninjau (Admin Jemaat, Superadmin): daftar pengajuan orang baru. */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const q = listQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json(await listPersonRequests(u, q.status), { headers: { "Cache-Control": "no-store" } });
});

/** Penjadwal: ajukan orang baru dari unggahan jadwal tim. Data belum masuk ke data jemaat sebelum disetujui. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  const r = await submitPersonRequest(u, submitBody.parse(await req.json()));
  return NextResponse.json(r, { status: r.existing ? 200 : 201 });
});
