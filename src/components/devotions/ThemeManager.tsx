"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi, errMsg, inputCls } from "@/components/jadwal/api";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { THEME_COLORS, themeColor } from "@/lib/devotionThemeColors";
import type { ThemeItem } from "./devotionUi";

const label = "text-xs font-extrabold text-[var(--ink-2)]";

/** Kelola tema renungan: daftar, tambah, ubah nama/keterangan/warna, hapus. Renungan di dalam tema yang dihapus menjadi renungan biasa. */
export default function ThemeManager({ initial }: { initial: ThemeItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(THEME_COLORS[0]!.key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (t?: ThemeItem) => {
    setError(null);
    setEditing(t ? t.id : "new");
    setName(t?.name ?? ""); setDescription(t?.description ?? "");
    // tema baru: warna pertama yang belum dipakai tema lain, supaya tiap tema tampak berbeda
    setColor(t?.color ?? THEME_COLORS.find((c) => !items.some((i) => i.color === c.key))?.key ?? THEME_COLORS[0]!.key);
  };

  const save = async () => {
    setError(null); setBusy(true);
    const payload = { name, description, color };
    const r = editing === "new" ? await callApi("POST", "/api/v1/devotion-themes", payload) : await callApi("PUT", `/api/v1/devotion-themes/${editing}`, payload);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    if (editing === "new") setItems((x) => [r.data as ThemeItem, ...x]);
    else setItems((x) => x.map((i) => (i.id === editing ? { ...i, name: r.data.name, description: r.data.description, color: r.data.color } : i)));
    showToast(editing === "new" ? "Tema dibuat" : "Tema disimpan");
    setEditing(null);
    router.refresh();
  };

  const remove = async (t: ThemeItem) => {
    const msg = t.total > 0 ? `Hapus tema "${t.name}"? ${t.total} renungan di dalamnya tidak ikut terhapus, hanya menjadi renungan biasa tanpa tema.` : `Hapus tema "${t.name}"?`;
    if (!(await askConfirm(msg, { danger: true, confirmLabel: "Hapus", title: "Hapus tema" }))) return;
    setBusy(true);
    const r = await callApi("DELETE", `/api/v1/devotion-themes/${t.id}`);
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setItems((x) => x.filter((i) => i.id !== t.id));
    showToast("Tema dihapus");
    router.refresh();
  };

  const form = (
    <div className="flex w-full flex-col gap-4 rounded-[22px] border border-[var(--line)] bg-white p-5 lg:max-w-[720px]">
      <h2 className="m-0 text-base font-extrabold">{editing === "new" ? "Tema baru" : "Ubah tema"}</h2>
      <label className="flex flex-col gap-1.5"><span className={label}>Nama tema</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Mis. Bulan Keluarga" className={inputCls} /></label>
      <label className="flex flex-col gap-1.5"><span className={label}>Keterangan singkat (boleh dikosongkan)</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} className="w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-3 text-sm font-medium leading-relaxed" /></label>
      <div className="flex flex-col gap-2">
        <span className={label}>Warna</span>
        <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Warna tema">
          {THEME_COLORS.map((c) => (
            <button key={c.key} type="button" role="radio" aria-checked={color === c.key} aria-label={c.label} title={c.label} onClick={() => setColor(c.key)}
              className="grid size-11 place-items-center rounded-full ring-offset-2" style={{ background: c.solid, boxShadow: color === c.key ? `0 0 0 3px #fff, 0 0 0 5px ${c.solid}` : "none" }}>
              {color === c.key && <span className="text-lg font-extrabold leading-none text-white">✓</span>}
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-[13px] font-extrabold" style={{ background: themeColor(color).soft, color: themeColor(color).ink }}>
          <span className="size-2 rounded-full" style={{ background: themeColor(color).solid }} aria-hidden="true" />{name.trim() || "Pratinjau tema"}
        </span>
      </div>
      {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-4 py-3 text-sm font-semibold text-[#9b1c1c]">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={save} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50">{editing === "new" ? "Buat tema" : "Simpan"}</button>
        <button type="button" onClick={() => setEditing(null)} className="text-sm font-bold text-[var(--ink-2)] hover:underline">Batal</button>
      </div>
    </div>
  );

  return (
    <div className="flex w-full max-w-[720px] flex-col gap-4 lg:max-w-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-[460px] text-[13.5px] font-medium leading-relaxed text-[var(--ink-2)]">Satu tema bisa memuat banyak renungan, mis. tema satu bulan. Tema bersifat opsional: renungan tanpa tema tetap biasa.</p>
        {editing === null && <button type="button" onClick={() => open()} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110">+ Tema baru</button>}
      </div>
      {editing === "new" && form}
      {items.length === 0 && editing === null ? (
        <p className="m-0 rounded-[20px] border border-[var(--line)] bg-white p-6 text-sm font-semibold text-[var(--ink-2)]">Belum ada tema.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0 lg:grid lg:grid-cols-2 lg:gap-4 2xl:grid-cols-3">
          {items.map((t) => {
            const c = themeColor(t.color);
            return editing === t.id ? <li key={t.id} className="lg:col-span-2 2xl:col-span-3">{form}</li> : (
              <li key={t.id} className="flex items-center gap-3 rounded-[20px] border bg-white p-4" style={{ borderColor: c.border, borderLeftWidth: 6, borderLeftColor: c.solid }}>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-[13px] font-extrabold" style={{ background: c.soft, color: c.ink }}><span className="size-2 flex-none rounded-full" style={{ background: c.solid }} aria-hidden="true" /><span className="truncate">{t.name}</span></span>
                  {t.description && <p className="m-0 text-[13.5px] font-medium leading-snug text-[var(--ink-2)]">{t.description}</p>}
                  <p className="m-0 text-[12.5px] font-semibold text-[var(--ink-2)]">{t.total} renungan{t.total > 0 ? ` · ${t.live} tayang` : ""}</p>
                </div>
                <div className="flex flex-none flex-col gap-2 sm:flex-row">
                  <button type="button" onClick={() => open(t)} className="h-10 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Ubah</button>
                  <button type="button" disabled={busy} onClick={() => remove(t)} className="h-10 rounded-xl border border-[#efc7c1] bg-white px-4 text-sm font-bold text-[#b4483b] hover:bg-[#fdf1f1] disabled:opacity-50">Hapus</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
