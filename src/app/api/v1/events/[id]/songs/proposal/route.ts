import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { approveProposal, getSetlist, returnProposal, submitProposal, withdrawProposal } from "@/lib/setlist";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("withdraw") }),
  z.object({ action: z.literal("return"), note: z.string().trim().max(500).default("") }),
  z.object({ action: z.literal("approve"), audience: z.enum(["ALL", "PW", "EBM", "USHER", "NONE"]), /** lagu usulan (id perpustakaan) yang ditolak masuk perpustakaan */ rejectLibrary: z.array(z.string().uuid()).max(60).default([]) }),
]);

/**
 * Alur usulan lagu Liturgos/WL: ajukan atau tarik kembali (Liturgos/WL), kembalikan atau setujui (Penjadwal).
 * Menyetujui = daftar langsung terbit ke pelayan dengan pilihan penerima notifikasi.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const b = body.parse(await req.json());
  let payload: Record<string, string | number | boolean> = {};
  let shared: unknown = null;
  if (b.action === "submit") payload = await submitProposal(u, id);
  else if (b.action === "withdraw") await withdrawProposal(u, id);
  else if (b.action === "return") { await returnProposal(u, id, b.note); payload = { note: !!b.note }; }
  else { const r = await approveProposal(u, id, b.audience, b.rejectLibrary); payload = { songs: r.songs, audience: b.audience, newSongs: r.newSongs, rejected: r.rejected }; shared = r.shared; }
  await audit({ tenantId: u.tenantId, userId: u.userId, action: `event.songs.${b.action}`, entity: "Event", entityId: id, payload });
  return NextResponse.json({ songs: await getSetlist(u, id), shared });
});
