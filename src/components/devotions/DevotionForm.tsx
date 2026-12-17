"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi, errMsg, inputCls } from "@/components/jadwal/api";
import Switch from "@/components/jadwal/Switch";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import Link from "next/link";
import { themeColor } from "@/lib/devotionThemeColors";
import { cleanVideoUrl } from "@/lib/devotionRules";
import { dayLabel, timeLabel, type DevotionItem, type ThemeItem } from "./devotionUi";
import DevotionReader from "./DevotionReader";
import { useDraftGuard } from "./useDraftGuard";

const label = "text-xs font-extrabold text-[var(--ink-2)]";
const area = "w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-3 text-sm font-medium leading-relaxed";

/** Satu bagian formulir yang sejajar dengan satu layar di mode baca. */
function Part({ n, title, hint, optional, children }: { n: number; title: string; hint: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-2xl border border-[var(--line)] p-4">
      <legend className="flex items-center gap-2 px-1">
        <span className="grid size-6 place-items-center rounded-full bg-[var(--primary-soft)] text-[12px] font-extrabold text-[var(--primary-ink)]">{n}</span>
        <span className="text-sm font-extrabold">{title}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${optional ? "bg-[var(--bg)] text-[var(--ink-2)]" : "bg-[#FBEFD6] text-[#6F4304]"}`}>{optional ? "opsional" : "wajib"}</span>
      </legend>
      <p className="m-0 text-xs font-medium leading-relaxed text-[var(--ink-2)]">{hint}</p>
      {children}
    </fieldset>
  );
}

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
  const [reflection, setReflection] = useState(initial?.reflection ?? "");
  const [options, setOptions] = useState<string[]>(initial?.reflectionOptions ?? []);
  const [prayer, setPrayer] = useState(initial?.prayer ?? "");
  const [shareLine, setShareLine] = useState(initial?.shareLine ?? "");
  const [videoUrl, setVideoUrl] = useState(initial?.videoUrl ?? "");
  const [videoNote, setVideoNote] = useState(initial?.videoNote ?? "");
  const [preview, setPreview] = useState(false);
  const [date, setDate] = useState(initial?.date ?? today);
  const [time, setTime] = useState(initial?.time ?? "07:00");
  const [notify, setNotify] = useState(initial?.notify ?? true);
  const [themeId, setThemeId] = useState<string | null>(initial?.theme?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tulisan disimpan otomatis di perangkat ini dan gerakan kembali (geser dari tepi layar) ditanyakan dulu.
  const guard = useDraftGuard(`renungan:${initial?.id ?? "baru"}`, { title, reference, verseText, body, reflection, options, prayer, shareLine, videoUrl, videoNote, date, time, notify, themeId });
  const leaveTo = (url: string) => { guard.release(); if (guard.hasExtraEntry()) router.replace(url); else router.push(url); };
  const applyDraft = () => {
    const r = guard.restore;
    if (!r) return;
    setTitle(r.title); setReference(r.reference); setVerseText(r.verseText); setBody(r.body); setReflection(r.reflection); setOptions(r.options);
    setPrayer(r.prayer); setShareLine(r.shareLine); setVideoUrl(r.videoUrl ?? ""); setVideoNote(r.videoNote ?? ""); setDate(r.date); setTime(r.time); setNotify(r.notify); setThemeId(r.themeId);
    guard.discardRestore();
  };
  const cancel = async () => {
    if (guard.dirty && !(await askConfirm("Buang tulisan ini? Perubahan yang belum disimpan akan hilang.", { danger: true, confirmLabel: "Buang", title: "Buang perubahan", cancelLabel: "Tetap menulis" }))) return;
    leaveTo("/renungan?tab=kelola");
  };

  const save = async (mode: "DRAFT" | "SCHEDULE") => {
    setError(null);
    setBusy(true);
    const payload = { title, reference, verseText, body, reflection, reflectionOptions: reflection.trim() ? options : [], prayer, shareLine, videoUrl, videoNote: videoUrl.trim() ? videoNote : "", mode, date: mode === "SCHEDULE" ? date : null, time: mode === "SCHEDULE" ? time : null, notify, themeId };
    const r = initial ? await callApi("PUT", `/api/v1/devotions/${initial.id}`, payload) : await callApi("POST", "/api/v1/devotions", payload);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast(live ? "Perubahan disimpan" : mode === "DRAFT" ? "Draf disimpan" : "Renungan dijadwalkan");
    leaveTo("/renungan?tab=kelola");
    router.refresh();
  };

  const remove = async () => {
    if (!initial || !(await askConfirm(`Hapus renungan "${initial.title}"? Renungan yang dihapus tidak tampil lagi untuk siapa pun.`, { danger: true, confirmLabel: "Hapus", title: "Hapus renungan" }))) return;
    setBusy(true);
    const r = await callApi("DELETE", `/api/v1/devotions/${initial.id}`);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast("Renungan dihapus");
    leaveTo("/renungan?tab=kelola");
    router.refresh();
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(live ? "SCHEDULE" : "SCHEDULE"); }} className="flex w-full max-w-[720px] flex-col gap-4 rounded-[22px] border border-[var(--line)] bg-white p-5 md:p-6 lg:max-w-none lg:p-8">
      {guard.restore && (
        <div data-keep className="flex flex-col gap-2.5 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] px-3.5 py-3 text-[13px] font-semibold leading-relaxed text-[#6F4304]">
          <p className="m-0"><b>Ada tulisan yang belum sempat disimpan</b>{guard.restore.title.trim() ? <>: &ldquo;{guard.restore.title.trim()}&rdquo;</> : ""}{guard.restoredAt ? `, tersimpan otomatis ${dayLabel(guard.restoredAt.toISOString())} pukul ${timeLabel(guard.restoredAt.toISOString())}` : ""}. Pulihkan untuk melanjutkan menulis dari situ; formulir di bawah akan terisi tulisan itu.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={applyDraft} className="h-10 rounded-lg bg-[#6F4304] px-4 text-[13px] font-extrabold text-white">Pulihkan tulisan</button>
            <button type="button" onClick={guard.discardRestore} className="h-10 rounded-lg border border-[#D9C58E] bg-white px-4 text-[13px] font-extrabold">Buang tulisan itu</button>
          </div>
        </div>
      )}
      {live && <p className="m-0 rounded-xl bg-[#E3F1EC] px-3.5 py-2.5 text-[13px] font-bold text-[#1F5F4A]">Sudah tayang{initial?.publishAt ? ` sejak ${dayLabel(initial.publishAt)}, ${timeLabel(initial.publishAt)}` : ""}. Perbaikan isi tampil seketika dan tidak mengirim notifikasi baru.</p>}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 2xl:grid-cols-3">
      <div className="flex min-w-0 flex-col gap-4 2xl:contents">
      <div className="flex min-w-0 flex-col gap-4">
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

      <Part n={1} title="Ayat" hint="Layar pertama yang dilihat pembaca: teks ayat dengan huruf besar. Teks diketik penulis sendiri; bila dikosongkan, layar ini menampilkan judul dan rujukan.">
        <label className="flex flex-col gap-1.5"><span className={label}>Ayat rujukan</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder="Mis. Markus 4:35–41" className={inputCls} /></label>
        <label className="flex flex-col gap-1.5"><span className={label}>Teks ayat</span>
          <textarea value={verseText} onChange={(e) => setVerseText(e.target.value)} maxLength={3000} rows={3} className={`${area} font-semibold italic`} /></label>
      </Part>

      </div>

      <div className="flex min-w-0 flex-col gap-4">
      <Part n={2} title="Isi renungan" hint="Bacaan utama. Pisahkan paragraf dengan satu baris kosong supaya enak dibaca.">
        <textarea aria-label="Isi renungan" value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} rows={9} className={`${area} lg:min-h-[300px]`} />
        <span className="text-right text-xs font-semibold text-[var(--ink-2)]">{body.length}/10000</span>
      </Part>

      <Part n={3} title="Video" optional hint="Tautan video pendamping (mis. YouTube). Muncul sebagai layar sesudah Renungan. Kosong = layar ini tidak ditampilkan.">
        <label className="flex flex-col gap-1.5"><span className={label}>Tautan video</span>
          <input type="url" inputMode="url" aria-label="Tautan video" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} maxLength={300} placeholder="https://www.youtube.com/watch?v=…" className={inputCls} /></label>
        {videoUrl.trim() && (
          <label className="flex flex-col gap-1.5"><span className={label}>Tentang video ini</span>
            <textarea aria-label="Penjelasan video" value={videoNote} onChange={(e) => setVideoNote(e.target.value)} maxLength={500} rows={3} placeholder="Mis. Kesaksian singkat Pdt. Budi tentang percaya di tengah badai (5 menit)." className={area} />
            <span className="text-right text-xs font-semibold text-[var(--ink-2)]">{videoNote.length}/500</span></label>
        )}
      </Part>
      </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">

      <Part n={4} title="Refleksi" optional hint="Satu pertanyaan untuk direnungkan pembaca. Kosong = layar ini tidak ditampilkan. Pembaca bisa mengetuk salah satu pilihan jawaban (bila Anda menambahkannya) atau menulis jawaban sendiri; jawabannya hanya bisa dilihat pembacanya sendiri.">
        <textarea aria-label="Refleksi" value={reflection} onChange={(e) => setReflection(e.target.value)} maxLength={600} rows={3} placeholder="Mis. Di bagian hidup mana Anda perlu mempercayakan badai itu kepada Tuhan hari ini?" className={area} />
      
        <div className="flex flex-col gap-2">
          <span className={label}>Pilihan jawaban (opsional, sampai 4)</span>
          {options.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input aria-label={`Pilihan ${i + 1}`} value={o} maxLength={80} onChange={(e) => setOptions((x) => x.map((v, j) => (j === i ? e.target.value : v)))} placeholder={`Pilihan ${i + 1}, mis. Ya, saya siap`} className={inputCls} />
              <button type="button" aria-label={`Hapus pilihan ${i + 1}`} onClick={() => setOptions((x) => x.filter((_, j) => j !== i))} className="h-11 w-11 flex-none rounded-xl border border-[#efc7c1] bg-white text-sm font-bold text-[#b4483b] hover:bg-[#fdf1f1]">✕</button>
            </div>
          ))}
          {options.length < 4 && <button type="button" onClick={() => setOptions((x) => [...x, ""])} className="self-start rounded-xl border border-[#D0D3E8] bg-white px-3.5 py-2 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">+ Tambah pilihan</button>}
          <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Tanpa pilihan, pembaca langsung menulis jawabannya sendiri. Pembaca selalu punya tombol Jawab sendiri.</p>
        </div>
      </Part>

      <Part n={5} title="Doa" optional hint="Doa penutup. Kosong = layar ini tidak ditampilkan.">
        <textarea aria-label="Doa" value={prayer} onChange={(e) => setPrayer(e.target.value)} maxLength={2000} rows={4} placeholder="Mis. Tuhan, ajar kami tenang di tengah badai…" className={area} />
      </Part>

      <Part n={6} title="Bagikan imanmu" optional hint="Satu kalimat yang pas dibagikan ke teman; pembaca membagikannya lewat tombol bagikan di kanan atas. Kosong = layar ini tidak ditampilkan.">
        <textarea aria-label="Bagikan imanmu" value={shareLine} onChange={(e) => setShareLine(e.target.value)} maxLength={300} rows={2} placeholder="Mis. Badai boleh datang, tetapi Tuhan tetap di perahu bersama kita." className={area} />
      </Part>

      <button type="button" onClick={() => setPreview(true)} disabled={!reference.trim() || !body.trim()} className="flex h-11 items-center justify-center gap-2 self-start rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] disabled:opacity-50">
        ▶ Pratinjau seperti pembaca
      </button>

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
      </div>
      </div>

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
        <button type="button" onClick={cancel} className="text-sm font-bold text-[var(--ink-2)] hover:underline">Batal</button>
      </div>
      {preview && (
        <DevotionReader preview onClose={() => setPreview(false)}
          d={{ id: initial?.id ?? "pratinjau", title: title.trim() || "Judul renungan", reference: reference.trim(), verseText: verseText.trim(), body: body.trim(), reflection: reflection.trim(), reflectionOptions: options.map((o) => o.trim()).filter(Boolean), answer: null, prayer: prayer.trim(), shareLine: shareLine.trim(), videoUrl: cleanVideoUrl(videoUrl) ?? "", videoNote: videoNote.trim(), state: "LIVE", publishAt: new Date().toISOString(), author: initial?.author ?? "Anda", theme: themes.find((t) => t.id === themeId) ?? null }} />
      )}
    </form>
  );
}
