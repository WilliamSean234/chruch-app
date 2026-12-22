"use client";

import { useState } from "react";
import { btnPrimary, card } from "@/components/jadwal/api";
import { ACCESS_ROLES, ACCESS_TABS, GRANTABLE_SHEETS, type RoleAccess } from "@/lib/settingsAccessRules";

const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${on ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[#D0D3E8] bg-white text-[var(--ink-2)] hover:bg-[var(--bg)]"}`;

/** Superadmin utama memilih tab Pengaturan (dan sheet impor) yang boleh dibuka tiap role. */
export default function AccessPanel({ initial }: { initial: Record<string, RoleAccess> }) {
  const [data, setData] = useState<Record<string, RoleAccess>>(initial);
  const [role, setRole] = useState<string>(ACCESS_ROLES[0].code);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cur = data[role] ?? { tabs: [], sheets: [] };
  const roleLabel = ACCESS_ROLES.find((r) => r.code === role)!.label;
  const sheetKeys = GRANTABLE_SHEETS.map(([k]) => k);

  const set = (next: RoleAccess) => { setData((d) => ({ ...d, [role]: next })); setMsg(null); };
  const toggleTab = (k: string) => set({ ...cur, tabs: cur.tabs.includes(k as never) ? cur.tabs.filter((x) => x !== k) : [...cur.tabs, k as never] });
  const toggleSheet = (k: string) => set({ ...cur, sheets: cur.sheets.includes(k as never) ? cur.sheets.filter((x) => x !== k) : [...cur.sheets, k as never] });

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/v1/settings-access", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ access: data }), cache: "no-store" });
      const d = await r.json().catch(() => null);
      setMsg(r.ok ? { ok: true, text: "Akses disimpan." } : { ok: false, text: d?.error?.message ?? "Gagal menyimpan. Coba lagi." });
    } catch { setMsg({ ok: false, text: "Koneksi terputus. Coba lagi." }); }
    setBusy(false);
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-extrabold">Akses tab Pengaturan</h2>
        <span className="text-xs font-medium text-[var(--ink-2)]">Superadmin selalu punya semua akses</span>
      </div>

      <h3 className="mt-3 text-sm font-extrabold">Role</h3>
      <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Role">
        {ACCESS_ROLES.map((r) => (
          <button key={r.code} type="button" aria-pressed={r.code === role} onClick={() => setRole(r.code)} className={`${chip(r.code === role)} flex items-center gap-1.5`}>
            {r.label}
            <span className={`rounded-full px-1.5 text-[11px] ${r.code === role ? "bg-white/25" : "bg-[var(--bg)] text-[var(--ink-2)]"}`}>{(data[r.code]?.tabs.length ?? 0) > 0 ? `${data[r.code]!.tabs.length} tab` : "Belum ada akses"}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 border-t border-[var(--line)] pt-3">
        <h3 className="text-sm font-extrabold">Tab yang boleh dibuka oleh {roleLabel}</h3>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Tab">
          {ACCESS_TABS.map((t) => (
            <button key={t.key} type="button" aria-pressed={cur.tabs.includes(t.key)} onClick={() => toggleTab(t.key)} className={chip(cur.tabs.includes(t.key))}>{t.label}</button>
          ))}
        </div>
        <p className="mt-1.5 text-xs font-medium text-[var(--ink-2)]">Kelola akun dan Akses tetap khusus Superadmin. Pemegang Permintaan daftar hanya bisa memberi akun tanpa role atau Pelayan. Cadangan data berisi seluruh data jemaat; Log aktivitas memuat catatan semua perubahan.</p>
      </div>

      {cur.tabs.includes("impor") && (
        <div className="mt-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-extrabold">Sheet yang boleh diimpor</h3>
            <button type="button" className="text-xs font-bold text-[var(--primary-ink)] underline" onClick={() => set({ ...cur, sheets: cur.sheets.length ? [] : [...sheetKeys] })}>
              {cur.sheets.length ? "Kosongkan" : "Pilih semua"}
            </button>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Sheet impor">
            {GRANTABLE_SHEETS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={cur.sheets.includes(k)} onClick={() => toggleSheet(k)} className={chip(cur.sheets.includes(k))}>{label}</button>
            ))}
          </div>
          <p className="mt-1.5 text-xs font-medium text-[var(--ink-2)]">Sheet Akun tidak bisa diberikan: hanya Superadmin yang boleh membuat akun beserta role-nya.</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {msg && <span className={`text-xs font-bold ${msg.ok ? "text-[var(--primary-ink)]" : "text-[#a12b2b]"}`} role="status">{msg.text}</span>}
        <button type="button" className={btnPrimary} onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan akses"}</button>
      </div>
    </section>
  );
}
