import { ApiError, handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { importSheets } from "@/lib/settingsAccessRules";
import { exportCurrent, isSheetKey } from "@/lib/importer/exportData";
import { type SheetKey } from "@/lib/importer/common";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Unduh data yang ada sekarang dalam format template impor. ?sheets=Orang,Ruangan (kosong = semua sheet). Superadmin, atau role yang diberi akses tab Impor data (hanya sheet yang dicentang). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const allowed = importSheets(await requireSettingsTab(u, "impor"));
  const raw = new URL(req.url).searchParams.get("sheets");
  const asked = raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : [];
  if (asked.some((x) => !isSheetKey(x))) throw new ApiError(400, "BAD_REQUEST", "Ada nama sheet yang tidak dikenal.");
  if (asked.some((x) => !allowed.includes(x as SheetKey))) throw new ApiError(403, "FORBIDDEN", "Ada sheet yang tidak boleh Anda unduh.");
  const keys = (asked.length ? asked : allowed) as SheetKey[];
  if (!keys.length) throw new ApiError(403, "FORBIDDEN", "Anda belum diberi akses ke sheet mana pun.");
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
