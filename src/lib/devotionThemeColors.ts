/**
 * Palet warna tema renungan (tetap, supaya kontras teksnya terjamin). Dipakai server (validasi) dan tampilan.
 * solid = warna pekat (garis, titik, tombol kecil), soft = latar lembut, border = garis tepi kartu, ink = teks di atas soft.
 */
export type ThemeColor = { key: string; label: string; solid: string; soft: string; softer: string; border: string; ink: string };

export const THEME_COLORS: ThemeColor[] = [
  { key: "indigo", label: "Nila", solid: "#2E3399", soft: "#E5E7F6", softer: "#F1F2FA", border: "#C9CCEB", ink: "#232A7A" },
  { key: "gold", label: "Emas", solid: "#B8860B", soft: "#FBEFD6", softer: "#FBF3DF", border: "#ECD9A8", ink: "#6F4304" },
  { key: "green", label: "Hijau", solid: "#2F8F6B", soft: "#E3F1EC", softer: "#EEF7F3", border: "#BFE0D0", ink: "#1F5F4A" },
  { key: "rose", label: "Mawar", solid: "#C2410C", soft: "#FCE7E0", softer: "#FDF1EC", border: "#F3C5B5", ink: "#8A2C07" },
  { key: "teal", label: "Tosca", solid: "#0E7490", soft: "#DDF1F6", softer: "#ECF8FB", border: "#B3DCE7", ink: "#0B5568" },
  { key: "purple", label: "Ungu", solid: "#7C3AED", soft: "#EDE5FC", softer: "#F5F0FE", border: "#D3C2F7", ink: "#5521B0" },
  { key: "pink", label: "Merah muda", solid: "#BE185D", soft: "#FBE3EE", softer: "#FDEFF5", border: "#F0BCD3", ink: "#8A1243" },
  { key: "slate", label: "Abu", solid: "#475569", soft: "#E8ECF1", softer: "#F2F4F7", border: "#CBD3DD", ink: "#334155" },
];

export const THEME_COLOR_KEYS = THEME_COLORS.map((c) => c.key);
export const DEFAULT_THEME_COLOR = "indigo";

/** Warna untuk kunci tertentu; kunci tak dikenal jatuh ke bawaan (aman bila palet berubah). */
export const themeColor = (key: string | null | undefined): ThemeColor => THEME_COLORS.find((c) => c.key === key) ?? THEME_COLORS[0]!;
