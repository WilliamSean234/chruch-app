import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safely } from "@/lib/notifyJobs";
import { sendDueAlerts } from "@/lib/serviceAlerts";
import { sendDueDevotions } from "@/lib/devotions";
import { cronGuard } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Pengirim alert pelayan dan notifikasi renungan yang baru tayang. Dipanggil tiap 5 menit oleh pemicu luar (mis. cron-job.org) dengan header `Authorization: Bearer <CRON_SECRET>`,
 * karena cron bawaan Vercel paket Hobby hanya boleh sekali sehari dan tidak dipasang di vercel.json.
 */
export async function GET(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const tenants = await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } });
  const out: Record<string, unknown> = {};
  for (const t of tenants) out[t.id] = { alert: await safely("alert", () => sendDueAlerts(t.id)), renungan: await safely("renungan", () => sendDueDevotions(t.id)) };
  return NextResponse.json({ ok: true, hasil: out });
}
