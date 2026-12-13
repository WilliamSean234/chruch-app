"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi, errMsg, inputCls } from "@/components/jadwal/api";
import Switch from "@/components/jadwal/Switch";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import Link from "next/link";
import { themeColor } from "@/lib/devotionThemeColors";
import { dayLabel, timeLabel, type DevotionItem, type ThemeItem } from "./devotionUi";

const label = "text-xs font-extrabold text-[var(--ink-2)]";

/**
 * Menulis atau mengubah renungan. Selama belum tayang semuanya bisa diubah (termasuk dijadikan draf atau dijadwal ulang).
 * Yang sudah tayang hanya isinya yang bisa diperbaiki, tanpa notifikasi baru.
 */
export default function DevotionForm({ initial, today, themes = [] }: { initial?: DevotionItem; today: string; themes?: ThemeItem[] }) {
  const router = useRouter();
  const live = initial?.state === "LIVE";
  const [title, setTitle] = useState(initial?.title ?? "");
  const [reference, setReference] = useState(initial?.reference ?? "");
  const [verseText, setVerseText] = useState(initial?.verseText ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [date, setDate] = useState(initial?.date ?? today);
  const [time, setTime] = useState(initial?.time ?? "07:00");
  const [notify, setNotify] = useState(initial?.notify ?? true);
  const [themeId, setThemeId] = useState<string | null>(initial?.theme?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (mode: "DRAFT" | "SCHEDULE") => {
    setError(null);
    setBusy(true);
    const payload = { title, reference, verseText, body, mode, date: mode === "SCHEDULE" ? date : null, time: mode === "SCHEDULE" ? time : null, notify, themeId };
    const r = initial ? await callApi("PUT", `/api/v1/devotions/${initial.id}`, payload) : await callApi("POST", "/api/v1/devotions", payload);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast(live ? "Perubahan disimpan" : mode === "DRAFT" ? "Draf disimpan" : "Renungan dijadwalkan");
    router.push("/renungan?tab=kelola");
    router.refresh();
  };

  const remove = async () => {
    if (!initial || !(await askConfirm(`Hapus renungan "${initial.title}"? Renungan yang dihapus tidak tampil lagi untuk siapa pun.`, { danger: true, confirmLabel: "Hapus", title: "Hapus renungan" }))) return;
    setBusy(true);
    const r = await callApi("DELETE", `/api/v1/devotions/${initial.id}`);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast("Renungan dihapus");
    router.push("/renungan?tab=kelola");
    router.refresh();
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(live ? "SCHEDULE" : "SCHEDULE"); }} className="flex w-full max-w-[720px] flex-col gap-4 rounded-[22px] border border-[var(--line)] bg-white p-5 md:p-6">
      {live && <p className="m-0 rounded-xl bg-[#E3F1EC] px-3.5 py-2.5 text-[13px] font-bold text-[#1F5F4A]">Sudah tayang{initial?.publishAt ? ` sejak ${dayLabel(initial.publishAt)}, ${timeLabel(initial.publishAt)}` : ""}. Perbaikan isi tampil seketika dan tidak mengirim notifikasi baru.</p>}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3"><span className={label}>Tema (opsional)</span><Link href="/renungan/tema" className="text-xs font-bold text-[var(--primary-ink)] hover:underline">Kelola tema</Link></div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tema">
          <button type="button" role="radio" aria-checked={themeId === null} onClick={() => setThemeId(null)} className={`rounded-full px-3.5 py-2 text-[13px] font-extrabold ${themeId === null ? "bg-[var(--ink)] text-white" : "bg-[var(--bg)] text-[var(--ink-2)] ring-1 ring-[var(--line)]"}`}>Renungan biasa</button>
          {themes.map((t) => {
            const c = themeColor(t.color);
            const on = themeId === t.id;
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => setThemeId(t.id)} className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                style={on ? { background: c.solid, color: "#fff" } : { background: c.soft, color: c.ink }}>
                <span className="size-2 rounded-full" style={{ background: on ? "#fff" : c.solid }} aria-hidden="true" />{t.name}
              </button>
            );
          })}
        </div>
        {themes.length === 0 && <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Belum ada tema. Buat tema (mis. tema bulan ini) lewat Kelola tema; renungan tanpa tema tetap bisa terbit.</p>}
      </div>
      <label className="flex flex-col gap-1.5"><span className={label}>Judul</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Mis. Tenang di Tengah Badai" className={inputCls} /></label>
      <label className="flex flex-col gap-1.5"><span className={label}>Ayat rujukan</span>
        <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder="Mis. Markus 4:35–41" className={inputCls} /></label>
      <label className="flex flex-col gap-1.5"><span className={label}>Teks ayat (diketik penulis, boleh dikosongkan)</span>
        <textarea value={verseText} onChange={(e) => setVerseText(e.target.value)} maxLength={3000} rows={3} className="w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-3 text-sm font-semibold italic leading-relaxed" /></label>
      <label className="flex flex-col gap-1.5"><span className={label}>Isi renungan</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} rows={9} className="w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-3 text-sm font-medium leading-relaxed" />
        <span className="text-right text-xs font-semibold text-[var(--ink-2)]">{body.length}/10000</span></label>

      {!live && (
        <div className="flex flex-col gap-3 rounded-2xl bg-[var(--bg)] p-4">
          <div className="flex flex-wrap gap-3">
            <label className="flex min-w-[160px] flex-1 flex-col gap-1.5"><span className={label}>Tayang tanggal</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></label>
            <label className="flex w-[130px] flex-col gap-1.5"><span className={label}>Jam</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} /></label>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold">Kirim notifikasi saat tayang</span>
            <Switch checked={notify} onChange={setNotify} label="Kirim notifikasi saat tayang" />
          </div>
          <p className="m-0 text-xs font-medium leading-relaxed text-[var(--ink-2)]">Waktu di masa lalu berarti tayang sekarang. Sebelum tayang, renungan hanya terlihat oleh penulis.</p>
        </div>
      )}

      {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-4 py-3 text-sm font-semibold text-[#9b1c1c]">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        {live ? (
          <button type="button" disabled={busy} onClick={() => save("SCHEDULE")} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50">Simpan perubahan</button>
        ) : (
          <>
            <button type="submit" disabled={busy} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50">{initial?.state === "SCHEDULED" ? "Simpan perubahan" : "Jadwalkan"}</button>
            <button type="button" disabled={busy} onClick={() => save("DRAFT")} className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] disabled:opacity-50">{initial?.state === "SCHEDULED" ? "Jadikan draf" : "Simpan draf"}</button>
          </>
        )}
        {initial && <button type="button" disabled={busy} onClick={remove} className="h-11 rounded-xl border border-[#efc7c1] bg-white px-4 text-sm font-bold text-[#b4483b] hover:bg-[#fdf1f1] disabled:opacity-50">Hapus</button>}
        <button type="button" onClick={() => router.push("/renungan?tab=kelola")} className="text-sm font-bold text-[var(--ink-2)] hover:underline">Batal</button>
      </div>
    </form>
  );
}
