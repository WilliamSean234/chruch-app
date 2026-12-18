import { z } from "zod";
import { EVENT_COLOR_KEYS, EVENT_MARKER_KEYS, HEX_COLOR_RE } from "./ui";

/** Warna titik dan penanda tanggal acara (opsional; null atau kosong = menurut jenis acara / tanpa penanda). Nilai di luar daftar ditolak. */
export const colorField = z.union([z.enum(EVENT_COLOR_KEYS), z.string().regex(HEX_COLOR_RE, "Kode warna harus #RRGGBB").transform((v) => v.toUpperCase())]).nullish();
export const markerField = z.enum(EVENT_MARKER_KEYS).nullish();
