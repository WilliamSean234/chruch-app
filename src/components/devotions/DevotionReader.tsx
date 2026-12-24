"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { themeColor } from "@/lib/devotionThemeColors";
import { activeStep, cleanVideoUrl, pageTarget, readerSteps, stepPosition, videoHost, type ReaderStep } from "@/lib/devotionRules";
import { drawCard, IMG_H, IMG_W, mixHex, type ShareContent } from "@/lib/devotionShareImage";
import { dayLabel, sameDay, timeLabel, type DevotionItem } from "./devotionUi";

export type ReaderData = Pick<DevotionItem, "id" | "title" | "reference" | "verseText" | "body" | "reflection" | "reflectionOptions" | "answer" | "prayer" | "shareLine" | "videoUrl" | "videoNote" | "state" | "publishAt" | "author" | "theme" | "read">;
export type NextItem = { id: string; title: string; reference: string; theme: { id: string; name: string; color: string } | null } | null;

const DARK = "#0b0d16";
// Tekstur butiran halus di atas warna dasar (SVG kecil, tanpa berkas gambar)
const NOISE = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>")}")`;

const mix = (color: string, pct: number, base = DARK) => `color-mix(in srgb, ${color} ${pct}%, ${base})`;

const LABEL: Record<ReaderStep, string> = { ayat: "Ayat", isi: "Renungan", video: "Video", refleksi: "Refleksi", doa: "Doa", bagikan: "Bagikan imanmu", selesai: "Selesai" };

/**
 * Mode baca renungan layar penuh ala cerita: geser ke atas untuk pindah layar (Ayat, Renungan, Refleksi, Doa, Bagikan imanmu, Selesai).
 * Latar gelap berwarna tema. Layar terakhir menandai renungan sudah dibaca. `preview` dipakai penulis untuk melihat hasil sebelum terbit:
 * tidak menandai dibaca dan tidak memuat renungan berikutnya.
 */
export default function DevotionReader({ d, canWrite = false, next = null, preview = false, onClose }: { d: ReaderData; canWrite?: boolean; next?: NextItem; preview?: boolean; onClose?: () => void }) {
  const router = useRouter();
  const live = d.state === "LIVE" && !preview;
  const c = themeColor(d.theme ? d.theme.color : "gold");
  const videoHref = cleanVideoUrl(d.videoUrl ?? "") || ""; // hanya http/https yang valid yang jadi layar Video
  const steps = useMemo(() => readerSteps({ ...d, videoUrl: videoHref }), [d, videoHref]);
  const box = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const segs = useRef<(HTMLSpanElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [read, setRead] = useState(!!d.read);
  const marking = useRef(false);
  const [answer, setAnswer] = useState(d.answer ?? null);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState(d.answer?.text ?? "");
  const [saving, setSaving] = useState(false);
  const [auto, setAuto] = useState(true); // tandai dibaca otomatis di layar terakhir; mati setelah pengguna membatalkan

  const accent = mix(c.solid, 38, "#ffffff"); // label dan garis: terang di atas latar gelap
  const today = d.publishAt ? sameDay(d.publishAt, new Date()) : false;

  // Gulir bebas mengikuti jari. Saat dilepas: pindah ke bagian tetangga hanya bila ditarik cukup jauh
  // (15% bila lambat, 70% bila cepat), selain itu kembali; di bagian yang panjang, luncuran berhenti di ujung bagian.
  // Geraknya memakai gulir halus bawaan browser, tanpa animasi buatan sendiri.
  const origin = useRef(0);
  const touching = useRef(false);
  const lastMove = useRef({ y: 0, t: 0, v: 0 }); // v: px per milidetik, positif = menggulir ke bawah
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current); }, []);

  const glide = useCallback((y: number) => {
    origin.current = y;
    box.current?.scrollTo({ top: y, behavior: "smooth" });
  }, []);

  const release = useCallback((v: number) => {
    const el = box.current;
    if (!el || touching.current) return;
    const tops = refs.current.map((r) => r?.offsetTop ?? 0);
    const heights = refs.current.map((r) => r?.offsetHeight ?? 0);
    const H = el.clientHeight;
    const pos = el.scrollTop;
    const gap = pageTarget(tops, heights, H, pos, origin.current, Math.abs(v) > 1 ? 0.7 : 0.15);
    if (gap !== null) { if (Math.abs(gap - pos) > 1) glide(gap); else origin.current = pos; return; }
    // di dalam satu bagian (mungkin panjang): luncuran berhenti di ujung bagian itu
    let o = 0;
    tops.forEach((t, i) => { if (t <= pos + 0.5) o = i; });
    const lo = tops[o] ?? 0;
    const hi = Math.max(lo, lo + (heights[o] ?? H) - H);
    const target = Math.min(hi, Math.max(lo, pos + v * 350));
    if (Math.abs(target - pos) > 1 && Math.abs(v) > 0.05) glide(target); else origin.current = pos;
  }, [glide]);

  const armIdle = useCallback(() => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => release(0), 150);
  }, [release]);

  const onTouchStart = (e: React.TouchEvent) => { touching.current = true; lastMove.current = { y: e.touches[0]?.clientY ?? 0, t: performance.now(), v: 0 }; };
  const onTouchMove = (e: React.TouchEvent) => {
    const y = e.touches[0]?.clientY ?? 0;
    const t = performance.now();
    const inst = (lastMove.current.y - y) / Math.max(1, t - lastMove.current.t);
    lastMove.current = { y, t, v: lastMove.current.v * 0.35 + inst * 0.65 };
  };
  const onTouchEnd = () => { touching.current = false; const m = lastMove.current; release(performance.now() - m.t < 100 ? m.v : 0); armIdle(); };

  const onScroll = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const tops = refs.current.map((r) => r?.offsetTop ?? 0);
    setActive(activeStep(tops, el.scrollTop, el.clientHeight));
    // Penanda kemajuan: tiap ruas terisi mulus mengikuti gulir (langsung ke elemen, tanpa render ulang).
    const pos = stepPosition(tops, el.scrollTop);
    segs.current.forEach((seg, j) => { if (seg) seg.style.transform = `scaleY(${Math.min(Math.max(pos - (j - 1), 0), 1)})`; });
    if (!touching.current) armIdle();
  }, [armIdle]);

  const goTo = useCallback((i: number) => {
    const to = refs.current[Math.max(0, Math.min(i, steps.length - 1))];
    if (to) glide(to.offsetTop);
  }, [steps.length, glide]);

  const close = () => (onClose ? onClose() : router.push("/renungan"));

  useEffect(() => { onScroll(); }, [onScroll, steps.length]);

  // Kunci gulir halaman di belakang dan beri fokus ke pembaca supaya tombol panah bekerja.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Layar terakhir terlihat = selesai dibaca.
  const doneRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!live || !auto || read || !doneRef.current || !box.current) return;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting) || marking.current) return;
      marking.current = true;
      void callApi("POST", `/api/v1/devotions/${d.id}/read`, { read: true }).then((r) => {
        if (r.ok) setRead(true); else { marking.current = false; showToast(errMsg(r.data), "error"); }
      });
    }, { root: box.current, threshold: 0.6 });
    io.observe(doneRef.current);
    return () => io.disconnect();
  }, [live, auto, read, d.id]);

  // Gambar layar yang sedang tampil, dibuat ulang di kanvas (1080 x 1920). Layar Selesai membagikan layar Ayat.
  const cards = useRef(new Map<string, File>());
  const makeImage = useCallback(async (step: ReaderStep): Promise<File | null> => {
    const key = step === "selesai" || step === "video" ? "ayat" : step; // layar Video dan Selesai membagikan layar Ayat
    const hit = cards.current.get(key);
    if (hit) return hit;
    const when = d.publishAt ? dayLabel(d.publishAt) : "";
    const footer = ["Renungan", d.theme?.name, when].filter(Boolean).join(" · ");
    const base = { footer };
    const content: ShareContent =
      key === "isi" ? { ...base, step: "isi", kicker: "Renungan", title: d.title, text: d.body, reference: d.reference }
      : key === "refleksi" ? { ...base, step: "refleksi", kicker: "Refleksi", text: d.reflection }
      : key === "doa" ? { ...base, step: "doa", kicker: "Doa", text: d.prayer }
      : key === "bagikan" ? { ...base, step: "bagikan", kicker: "Bagikan imanmu", text: d.shareLine, reference: d.reference }
      : d.verseText ? { ...base, step: "ayat", kicker: today ? "Ayat hari ini" : "Ayat", text: d.verseText, reference: d.reference }
      : { ...base, step: "ayat", kicker: "Renungan", text: d.title, reference: d.reference };
    try { await document.fonts.ready; } catch { /* lanjut dengan font yang ada */ }
    const cv = document.createElement("canvas");
    cv.width = IMG_W; cv.height = IMG_H;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    drawCard(ctx, content, { solid: c.solid, accent: mixHex(c.solid, 38, "#ffffff"), sans: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif", serif: 'ui-serif, Georgia, Cambria, "Times New Roman", serif' });
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
    if (!blob) return null;
    const file = new File([blob], `renungan-${key}.png`, { type: "image/png" });
    cards.current.set(key, file);
    return file;
  }, [d, c.solid, today]);

  // Siapkan gambar layar yang sedang tampil lebih dulu supaya tombol bagikan langsung membuka menu bagikan.
  useEffect(() => {
    const step = steps[active];
    if (!step) return;
    const t = window.setTimeout(() => { void makeImage(step); }, 500);
    return () => window.clearTimeout(t);
  }, [active, steps, makeImage]);

  const share = async () => {
    const step = steps[active] ?? "ayat";
    const url = preview ? "" : `${window.location.origin}/renungan/${d.id}`;
    const caption = [d.title, d.reference].join("\n");
    try {
      const file = await makeImage(step);
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      if (file) { // perangkat tanpa menu bagikan gambar (mis. komputer): simpan gambarnya
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        showToast("Gambar disimpan");
        return;
      }
      if (navigator.share) { await navigator.share({ title: d.title, text: caption, ...(url ? { url } : {}) }); return; }
      await navigator.clipboard.writeText([caption, url].filter(Boolean).join("\n"));
      showToast("Disalin ke papan klip");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return; // pengguna menutup lembar bagikan
      showToast("Tidak bisa membagikan dari sini", "error");
    }
  };

  // Simpan jawaban refleksi. Pratinjau hanya mengubah tampilan, tidak menyimpan apa pun.
  const saveAnswer = async (choice: string, text: string) => {
    if (preview) { setAnswer(choice || text ? { choice, text } : null); setTyping(false); return; }
    setSaving(true);
    const r = await callApi("PUT", `/api/v1/devotions/${d.id}/answer`, { choice, text });
    setSaving(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setAnswer(r.data.answer ?? null);
    setTyping(false);
  };

  const unread = async () => {
    const r = await callApi("POST", `/api/v1/devotions/${d.id}/read`, { read: false });
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    marking.current = false; setAuto(false); setRead(false);
    showToast("Ditandai belum dibaca");
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); goTo(active + 1); }
    else if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); goTo(active - 1); }
    else if (e.key === "Escape") close();
  };

  const bg = { backgroundColor: mix(c.solid, 24) }; // gelap dengan nuansa warna tema; tekstur halus ada di NOISE
  const btn = "grid size-10 place-items-center rounded-full bg-white/12 text-white backdrop-blur hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white";
  const kicker = "text-[12px] font-extrabold uppercase tracking-[0.14em]";

  return (
    <div className="fixed inset-0 z-[70] text-white" style={{ background: DARK }} role="dialog" aria-modal="true" aria-label={`Renungan: ${d.title}`}>
      <div ref={box} tabIndex={-1} onScroll={onScroll} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onKeyDown={onKey} className="h-full overflow-y-auto overscroll-contain outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {steps.map((s, i) => (
          <section key={s} ref={(el) => { refs.current[i] = el; if (s === "selesai") doneRef.current = el; }} aria-label={LABEL[s]} className="relative flex min-h-[100dvh] flex-col justify-center pb-24 pl-7 pr-12 pt-24 sm:px-7" style={bg}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-35 mix-blend-overlay" style={{ backgroundImage: NOISE }} />
            <div className="relative mx-auto w-full max-w-[460px]">
              {s === "ayat" && (
                <div className="flex flex-col gap-5">
                  {d.theme && <span className="self-start rounded-full bg-white/14 px-3 py-1 text-[12px] font-extrabold">{d.theme.name}</span>}
                  <span className={kicker} style={{ color: accent }}>{today ? "Ayat hari ini" : "Ayat"}</span>
                  {d.verseText ? (
                    <>
                      <span className="-mb-2 text-[17px] font-extrabold" style={{ color: accent }}>{d.reference}</span>
                      <p className="m-0 whitespace-pre-line font-serif text-[20px] font-medium leading-[1.55] sm:text-[22px]">{d.verseText}</p>
                    </>
                  ) : (
                    <>
                      <h1 className="m-0 font-serif text-[32px] font-medium leading-[1.25] sm:text-[36px]">{d.title}</h1>
                      <span className="text-[16px] font-bold" style={{ color: accent }}>{d.reference}</span>
                    </>
                  )}
                  {!live && !preview && <p className="m-0 rounded-xl bg-black/30 px-3 py-2 text-[13px] font-bold text-[#f5deb0]">{d.state === "DRAFT" ? "Draf: belum tayang." : `Terjadwal tayang ${d.publishAt ? `${dayLabel(d.publishAt)}, ${timeLabel(d.publishAt)}` : ""}.`}</p>}
                </div>
              )}

              {s === "isi" && (
                <div className="flex flex-col gap-4">
                  <span className={kicker} style={{ color: accent }}>Renungan</span>
                  <h2 className="m-0 text-[26px] font-extrabold leading-tight tracking-tight">{d.title}</h2>
                  <div className="whitespace-pre-line text-[17px] font-medium leading-[1.75] text-white/90">{d.body}</div>
                </div>
              )}

              {s === "video" && videoHref && (
                <div className="flex flex-col gap-5">
                  <span className={kicker} style={{ color: accent }}>Video</span>
                  {d.videoNote && <p className="m-0 whitespace-pre-line text-[18px] font-medium leading-[1.7] text-white/90">{d.videoNote}</p>}
                  <a href={videoHref} target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 rounded-2xl border border-white/25 bg-white/10 p-4 hover:bg-white/15">
                    <span className="grid size-14 flex-none place-items-center rounded-full bg-white text-[#161a33]" aria-hidden="true">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[17px] font-extrabold leading-snug">Tonton video</span>
                      <span className="truncate text-[13px] font-semibold text-white/70">{videoHost(videoHref)} · dibuka di tab baru</span>
                    </span>
                  </a>
                </div>
              )}

              {s === "refleksi" && (
                <div className="flex flex-col gap-5">
                  <span className={kicker} style={{ color: accent }}>Refleksi</span>
                  <p className="m-0 whitespace-pre-line font-serif text-[26px] font-medium leading-[1.45]">{d.reflection}</p>
                  {(live || preview) && (
                    <div className="flex flex-col gap-2.5">
                      {d.reflectionOptions.map((o) => {
                        const on = answer?.choice === o;
                        return (
                          <button key={o} type="button" disabled={saving} aria-pressed={on} onClick={() => { setTyping(false); void saveAnswer(on ? "" : o, ""); }}
                            className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left text-[16px] font-bold disabled:opacity-60 ${on ? "border-white bg-white text-[#161a33]" : "border-white/25 bg-white/10 text-white hover:bg-white/15"}`}>
                            <span className={`grid size-5 flex-none place-items-center rounded-full border text-[12px] ${on ? "border-[#161a33] bg-[#161a33] text-white" : "border-white/50"}`} aria-hidden="true">{on ? "✓" : ""}</span>
                            <span className="min-w-0 flex-1">{o}</span>
                          </button>
                        );
                      })}
                      {!typing && answer?.text ? (
                        <div className="flex flex-col gap-2 rounded-2xl border border-white bg-white px-4 py-3.5 text-[#161a33]">
                          <span className="text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-[#161a33]/60">Jawabanmu</span>
                          <span className="whitespace-pre-line text-[16px] font-semibold leading-snug">{answer.text}</span>
                          <span className="flex gap-4 text-[13px] font-bold">
                            <button type="button" onClick={() => { setDraft(answer.text); setTyping(true); }} className="underline underline-offset-2">Ubah</button>
                            <button type="button" disabled={saving} onClick={() => { setDraft(""); void saveAnswer("", ""); }} className="underline underline-offset-2">Hapus</button>
                          </span>
                        </div>
                      ) : typing ? (
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-white/30 bg-black/25 p-3">
                          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} rows={4} placeholder="Tulis jawabanmu sendiri…" aria-label="Jawaban sendiri"
                            className="w-full resize-none rounded-xl bg-white px-3.5 py-3 text-[16px] font-medium leading-snug text-[#161a33] outline-none" />
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[12px] font-semibold text-white/60">{draft.length}/500 · hanya Anda yang melihatnya</span>
                            <span className="flex gap-2">
                              <button type="button" onClick={() => { setTyping(false); setDraft(answer?.text ?? ""); }} className="h-10 rounded-xl px-3 text-[14px] font-bold text-white/80 hover:text-white">Batal</button>
                              <button type="button" disabled={saving || !draft.trim()} onClick={() => saveAnswer("", draft)} className="h-10 rounded-xl bg-white px-4 text-[14px] font-extrabold text-[#161a33] disabled:opacity-50">Simpan</button>
                            </span>
                          </div>
                        </div>
                      ) : (
                        <button type="button" onClick={() => { setDraft(""); setTyping(true); }} className="flex items-center gap-3 rounded-2xl border border-dashed border-white/40 px-4 py-3.5 text-left text-[16px] font-bold text-white/90 hover:bg-white/10">
                          <span className="grid size-5 flex-none place-items-center text-[18px]" aria-hidden="true">✎</span>{d.reflectionOptions.length ? "Jawab sendiri" : "Tulis jawabanmu"}
                        </button>
                      )}
                      {answer && !typing && <p className="m-0 text-[12.5px] font-semibold text-white/65">Jawaban tersimpan. Hanya Anda yang bisa melihatnya.</p>}
                    </div>
                  )}
                </div>
              )}

              {s === "doa" && (
                <div className="flex flex-col gap-5">
                  <span className={kicker} style={{ color: accent }}>Doa</span>
                  <p className="m-0 whitespace-pre-line text-[18px] font-medium italic leading-[1.8] text-white/90">{d.prayer}</p>
                </div>
              )}

              {s === "bagikan" && (
                <div className="flex flex-col gap-5">
                  <span className={kicker} style={{ color: accent }}>Bagikan imanmu</span>
                  <p className="m-0 whitespace-pre-line font-serif text-[26px] font-medium leading-[1.45]">{d.shareLine}</p>
                </div>
              )}

              {s === "selesai" && (
                <div className="flex flex-col items-center gap-5 text-center">
                  <h2 className="m-0 text-[26px] font-extrabold tracking-tight">{preview ? "Akhir pratinjau" : live ? (read ? "Renungan selesai" : "Menandai…") : "Akhir renungan"}</h2>
                  {live && read && <p className="m-0 text-[14px] font-medium text-white/70">Sudah ditandai dibaca.{" "}<button type="button" onClick={unread} className="font-bold underline underline-offset-2">Batalkan</button></p>}
                  {preview && <button type="button" onClick={close} className="h-12 rounded-2xl bg-white px-6 text-[15px] font-extrabold text-[#161a33]">Kembali ke formulir</button>}
                  {!preview && live && next && (
                    <Link href={`/renungan/${next.id}`} className="mt-2 flex w-full flex-col gap-1 rounded-2xl border border-white/20 bg-white/10 p-4 text-left hover:bg-white/15">
                      <span className="text-[11.5px] font-extrabold uppercase tracking-[0.14em]" style={{ color: accent }}>Berikutnya</span>
                      <span className="text-[17px] font-extrabold leading-snug">{next.title}</span>
                      <span className="text-[13px] font-semibold text-white/70">{next.reference}{next.theme ? ` · ${next.theme.name}` : ""}</span>
                    </Link>
                  )}
                  {!preview && live && !next && read && <p className="m-0 text-[14px] font-medium text-white/70">Semua renungan terbaru sudah Anda baca.</p>}
                  {!preview && <Link href="/renungan" className="text-[14px] font-bold underline underline-offset-2">Semua renungan</Link>}
                </div>
              )}
            </div>

            {i < steps.length - 1 && i === active && (
              <button type="button" onClick={() => goTo(i + 1)} className="absolute inset-x-0 bottom-6 mx-auto flex flex-col items-center gap-1 text-[12px] font-bold text-white/65 hover:text-white" aria-label="Lanjut ke layar berikutnya">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="animate-bounce"><path d="m6 15 6-6 6 6" /></svg>
                Geser ke atas
              </button>
            )}
          </section>
        ))}
      </div>

      {/* Bilah atas dan penanda kemajuan tetap di tempat saat layar berpindah. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" onClick={close} aria-label={preview ? "Tutup pratinjau" : "Kembali"} className={`${btn} pointer-events-auto`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div className="pointer-events-auto flex items-center gap-2">
          {canWrite && !preview && <Link href={`/renungan/${d.id}/ubah`} className="flex h-10 items-center rounded-full bg-white/12 px-4 text-[13px] font-extrabold text-white backdrop-blur hover:bg-white/20">Ubah</Link>}
          <button type="button" onClick={share} aria-label="Bagikan" className={btn}><ShareIcon /></button>
        </div>
      </div>

      <nav aria-label="Posisi layar" className="absolute right-1 top-1/2 flex -translate-y-1/2 flex-col">
        {steps.map((s, i) => (
          <button key={s} type="button" onClick={() => goTo(i)} aria-label={LABEL[s]} aria-current={i === active} className="group flex h-[34px] w-8 items-center justify-center">
            <span className="relative block h-[26px] w-[3px] overflow-hidden rounded-full bg-white/25 shadow-[0_0_0_0.5px_rgba(0,0,0,0.15)] transition-[width] duration-200 group-hover:w-1">
              <span ref={(el) => { segs.current[i] = el; }} className="absolute inset-0 origin-top rounded-full bg-white will-change-transform" style={{ transform: i === 0 ? "scaleY(1)" : "scaleY(0)" }} />
            </span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function ShareIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
  );
}
