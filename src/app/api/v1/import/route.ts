import { NextResponse } from "next/server";
import { ApiError, handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requireSettingsTab } from "@/lib/settingsAccess";
import { importSheets } from "@/lib/settingsAccessRules";
import { runImport } from "@/lib/importer";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Impor data dari file Excel. Superadmin, atau role yang diberi akses tab Impor data (hanya sheet yang dicentang).
 * mode=preview memeriksa saja, mode=apply menyimpan. update=1: data yang sudah ada diperbarui (tanpa itu: hanya menambah).
 */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  const access = await requireSettingsTab(u, "impor");
  const form = await req.formData();
  const file = form.get("file");
  const mode = form.get("mode") === "apply" ? "apply" : "preview";
  const update = form.get("update") === "1";
  if (!(file instanceof File)) throw new ApiError(400, "BAD_REQUEST", "Pilih file Excel (.xlsx) dulu.");
  if (!/\.xlsx$/i.test(file.name)) throw new ApiError(400, "BAD_REQUEST", "Format harus .xlsx.");
  if (file.size > MAX_BYTES) throw new ApiError(400, "BAD_REQUEST", "File terlalu besar (maks 10 MB).");
  const result = await runImport(u, Buffer.from(await file.arrayBuffer()), mode, update, new Set(importSheets(access)));
  return NextResponse.json(result);
});
