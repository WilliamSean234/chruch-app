import { NextResponse } from "next/server";
import { badRequest, handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { attendanceReport } from "@/lib/attendanceReport";
import { reportFileName, reportWorkbook } from "@/lib/attendanceXlsx";

export const runtime = "nodejs";

/**
 * Rekap kehadiran: ?year=2026&months=10,11,12&event=Ibadah Minggu&event=Mandarin (event kosong = semua acara).
 * Tanpa `as`: JSON untuk pratinjau; `as=xlsx`: file Excel.
 */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest("Tahun tidak valid.");
  const months = (q.get("months") ?? "").split(",").map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);
  if (!months.length) throw badRequest("Pilih minimal satu bulan.");
  const names = q.getAll("event").map((x) => x.trim()).filter(Boolean).slice(0, 100);
  const rep = await attendanceReport(u, year, months, names);
  if (q.get("as") === "xlsx") {
    return new Response(new Uint8Array(reportWorkbook(rep)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${reportFileName(year, months)}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json(rep);
});
