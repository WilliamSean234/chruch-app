import { ApiError, handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { exportCurrent, isSheetKey } from "@/lib/importer/exportData";
import { SHEET_LIST, type SheetKey } from "@/lib/importer/common";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Unduh data yang ada sekarang dalam format template impor. ?sheets=Orang,Ruangan (kosong = semua sheet). Hanya Superadmin (user.manage). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "user.manage");
  const raw = new URL(req.url).searchParams.get("sheets");
  const asked = raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : [];
  if (asked.some((x) => !isSheetKey(x))) throw new ApiError(400, "BAD_REQUEST", "Ada nama sheet yang tidak dikenal.");
  const keys = (asked.length ? asked : SHEET_LIST.map((s) => s.key)) as SheetKey[];
  const { file } = await exportCurrent(u.tenantId, keys);
  const stamp = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="data-gereja-${stamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
});
