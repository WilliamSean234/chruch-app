import { z } from "zod";
import { THEME_COLOR_KEYS } from "./devotionThemeColors";
import { tidyLine, tidyText } from "./devotionRules";

/** Isian tema renungan (murni, tanpa database, mudah diuji). */
export const THEME_LIMITS = { name: 60, description: 300 } as const;

export const themeBody = z.object({
  name: z.string().transform(tidyLine).pipe(z.string().min(2, "Isi nama tema.").max(THEME_LIMITS.name, "Nama tema terlalu panjang.")),
  description: z.string().transform(tidyText).pipe(z.string().max(THEME_LIMITS.description, "Keterangan tema terlalu panjang.")).default(""),
  color: z.string().refine((c) => THEME_COLOR_KEYS.includes(c), "Pilih warna dari daftar."),
});
export type ThemeBody = z.infer<typeof themeBody>;
