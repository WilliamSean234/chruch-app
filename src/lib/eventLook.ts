import { z } from "zod";
import { EVENT_COLOR_KEYS, EVENT_MARKER_KEYS } from "./ui";

/** Warna titik dan penanda tanggal acara (opsional; null atau kosong = menurut jenis acara / tanpa penanda). Nilai di luar daftar ditolak. */
export const colorField = z.enum(EVENT_COLOR_KEYS).nullish();
export const markerField = z.enum(EVENT_MARKER_KEYS).nullish();
