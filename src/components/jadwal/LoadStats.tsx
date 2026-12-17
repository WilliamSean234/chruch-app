"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, FilterBar, FMonth, FSearch, FSelect, listCard } from "@/components/ui/Filters";
import Pager from "@/components/ui/Pager";
import { useOpenRows } from "@/components/ui/CompactList";
import { showNotice } from "@/components/ui/NoticeHost";
import { showToast } from "@/components/ui/Toast";
import { useDebounced, usePagedList } from "@/components/ui/usePagedList";
import { btnGhost } from "@/components/jadwal/api";
import LoadRuleDialog from "@/components/jadwal/LoadRuleDialog";
import { LEVEL_STYLE } from "@/components/jadwal/LoadHint";
import { DEFAULT_LOAD_RULE, dayGap, levelOfGap, loadRuleText, shiftDay, teamsText, VISIT_WINDOW, visitRuleText, type LoadLevel, type LoadRuleInfo, type LoadRow, type LoadSummary } from "@/lib/loadStats";
import { dayShort, hm, monthRange, REHEARSAL_TONE, toneFor, WEEKDAYS, ymd } from "@/lib/ui";

type Options = { teams: { id: string; name: string }[]; years: number[] };
/** Nilai filter Tim untuk melihat semua orang di semua tim (khusus orang EBM). */
const ALL_PEOPLE = "__all";
type Extra = { summary: LoadSummary; rule: LoadRuleInfo; canEditRule: boolean; scoped: boolean; canAll: boolean; truncated: boolean; options: Options };

/** Hari (MIN..SAB), angka tanggal, dan tanggal ISO dalam zona gereja; sama dengan rekap di bawah kalender. */
function dateBits(iso: string) {
  const key = ymd(iso);
  const [y, m, d] = key.split("-").map(Number);
  const wd = new Date(Date.UTC(y!, m! - 1, d)).getUTCDay();
  return { iso: key, day: d!, weekday: WEEKDAYS[wd]!, sunday: wd === 0 };
}

/** Kartu angka. Bila `level` diberikan dan angkanya > 0, kartu diwarnai menurut tingkat; kartu bisa diklik untuk menyaring daftar. */
function Stat({ label, value, level, active, onClick }: { label: string; value: string | number; level?: LoadLevel; active?: boolean; onClick?: () => void }) {
  const st = level && Number(value) > 0 ? LEVEL_STYLE[level] : null;
  const style = st ? { background: st.bg, borderColor: st.dot, color: st.fg } : undefined;
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-bold" style={st ? { color: st.fg } : { color: "var(--ink-2)" }}>
        {level && <span className="size-2 flex-none rounded-full" style={{ background: LEVEL_STYLE[level].dot }} aria-hidden="true" />}{label}
      </span>
      <span className="text-2xl font-extrabold leading-none">{value}</span>
    </>
  );
  const cls = `flex flex-col gap-1 rounded-2xl border bg-white px-4 py-3 text-left ${active ? "ring-2 ring-[var(--primary)]" : ""} border-[var(--line)]`;
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={!!active} className={cls} style={style}>{body}</button>
    : <div className={cls} style={style}>{body}</div>;
}

/** Lencana di kanan baris: warna menurut tingkat (merah tinggi, kuning sedang, hijau wajar, abu-abu belum bertugas). Lebar tetap di HP supaya sejajar. */
function Count({ r }: { r: LoadRow }) {
  const base = "whitespace-nowrap rounded-full px-2.5 py-0.5 text-center text-xs font-extrabold max-md:w-[150px] max-md:px-1.5 max-md:text-[11.5px]";
  const st = LEVEL_STYLE[r.level];
  // latihan ikut dihitung: "2 ibadah, 3 latihan"; teksnya lebih panjang, jadi boleh turun baris
  const count = r.rehearsals > 0 ? `${r.events} ibadah, ${r.rehearsals} latihan` : `${r.events} ibadah`;
  const text = r.level === "BELUM" ? "Belum bertugas" : r.level === "WAJAR" ? count : `${count} · ${st.label}`;
  const wrap = r.rehearsals > 0 ? " !whitespace-normal leading-tight" : "";
  return <span className={base + wrap} style={{ background: st.bg, color: st.fg }} title={st.label}>{text}</span>;
}

type Service = LoadRow["services"][number];
type ServiceRow = { s: Service; seats: string[]; teams: string[] };
/** Satu ibadah satu baris: kursi yang dipegang orang yang sama di ibadah (waktu dan judul) yang sama digabung, mis. "Bass, PIC". */
function groupServices(list: Service[]): ServiceRow[] {
  const out: ServiceRow[] = [];
  for (const s of list) {
    const hit = out.find((g) => g.s.at === s.at && g.s.title === s.title);
    if (!hit) { out.push({ s, seats: s.seat ? [s.seat] : [], teams: [s.team] }); continue; }
    if (s.seat && !hit.seats.includes(s.seat)) hit.seats.push(s.seat);
    if (!hit.teams.includes(s.team)) hit.teams.push(s.team);
  }
  return out;
}

/** Rincian satu orang (dibuka dengan mengetuk namanya): per tim, posisi yang bisa, jarak terdekat, dan daftar tanggal bertugas. */
function PersonDetail({ r, id, today, rule }: { r: LoadRow; id: string; today: string; rule: LoadRuleInfo }) {
  return (
    <div id={id} className="mb-2 ml-9 flex flex-col gap-1.5">
      {r.teams.length > 0 && (
        <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">
          Per tim: {teamsText(r.teams)}{r.seats !== r.events ? ` · ${r.seats} kursi` : ""}
        </p>
      )}
      {r.can.length > 0 && <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">Bisa: {r.can.join(", ")}</p>}
      {r.closest && (() => { const st = LEVEL_STYLE[levelOfGap(r.closest.gap, rule)]; return (
        <p className="m-0 rounded-lg px-2.5 py-1.5 text-xs font-bold" style={{ background: st.bg, color: st.fg }}>
          Jarak terdekat antar ibadah {r.closest.gap} hari: {dayShort(`${r.closest.from}T05:00:00Z`)} → {dayShort(`${r.closest.to}T05:00:00Z`)}.
        </p>
      ); })()}
      {r.busiest && (
        <p className="m-0 rounded-lg px-2.5 py-1.5 text-xs font-bold" style={{ background: LEVEL_STYLE[r.busiest.level].bg, color: LEVEL_STYLE[r.busiest.level].fg }}>
          Terpadat: {r.busiest.visits} hari ke gereja dalam {VISIT_WINDOW} hari ({dayShort(`${r.busiest.from}T05:00:00Z`)} → {dayShort(`${r.busiest.to}T05:00:00Z`)}).
        </p>
      )}
      {r.services.length === 0 && (
        <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">
          Belum bertugas di periode ini. {r.last ? `Terakhir bertugas sebelumnya: ${dayShort(r.last)}.` : "Belum ada jadwal sebelumnya yang tercatat."}
        </p>
      )}
      {r.services.length > 0 && (
        <ul className="flex flex-col gap-1">
          {groupServices(r.services).map(({ s, seats, teams }, i) => {
            const latihan = s.kind === "LATIHAN";
            const t = latihan ? REHEARSAL_TONE : toneFor(s.title);
            const d = dateBits(s.at);
            return (
              <li key={`${s.eventId}-${i}`} className="flex items-center gap-2.5" style={{ opacity: d.iso < today ? 0.62 : 1 }}>
                <span className="flex w-[46px] flex-none items-baseline justify-end gap-1">
                  <span className={`text-[10.5px] font-bold tracking-[0.06em] ${d.sunday ? "text-[var(--gold-ink)]" : "text-[var(--ink-2)]"}`}>{d.weekday}</span>
                  <span className={`text-[13px] font-extrabold ${d.iso === today ? "text-[var(--primary)]" : "text-[var(--ink)]"}`}>{d.day}</span>
                </span>
                <span className="flex min-h-[28px] min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-bold leading-tight"
                  style={{ background: t.bg, color: t.fg }} title={latihan ? s.title : `${s.title} · ${seats.join(", ")} · ${teams.join(", ")}`}>
                  <span className="size-[7px] flex-none rounded-full" style={latihan ? { border: `1.5px solid ${t.dot}` } : { background: t.dot }} aria-hidden="true" />
                  <span className="min-w-0 truncate">{hm(s.at)} {latihan ? s.title : t.short}</span>
                  <span className="ml-auto flex-none font-semibold opacity-80">{seats.join(", ")}</span>
                </span>
                <span className="w-[74px] flex-none whitespace-nowrap rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-extrabold"
                  style={s.gap !== null && s.level !== "WAJAR" ? { background: LEVEL_STYLE[s.level].bg, color: LEVEL_STYLE[s.level].fg } : { color: "var(--ink-2)" }}
                  title={s.gap === null ? "Tidak ada tugas dalam beberapa hari sebelumnya" : `${s.gap} hari setelah tugas sebelumnya`}>
                  {s.gap === null ? "—" : `+${s.gap} hari`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Kolom lebar tetap supaya sumbu tanggal sejajar dengan garis tiap orang (di HP nama di atas, garis di bawahnya). */
const TL_GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 md:grid-cols-[130px_minmax(0,1fr)_170px]";

type Pt = { iso: string; level: LoadRow["level"]; gap: number | null; label: string; /** true bila hari itu hanya ada latihan (titik kosong). */ onlyRehearsal: boolean };
/** Tanggal bertugas menjadi titik: dua ibadah di hari yang sama satu titik; tingkat diambil dari yang pertama (jarak sebenarnya). */
function points(r: LoadRow): Pt[] {
  const out: Pt[] = [];
  for (const g of groupServices([...r.services].sort((a, b) => a.at.localeCompare(b.at)))) {
    const s = g.s;
    const d = dateBits(s.at);
    const text = `${hm(s.at)} ${s.title}${g.seats.length ? ` (${g.seats.join(", ")})` : ""}`;
    const last = out[out.length - 1];
    if (last && last.iso === d.iso) { last.label += `; ${text}`; if (s.kind !== "LATIHAN") last.onlyRehearsal = false; }
    else out.push({ iso: d.iso, level: s.level, gap: s.gap, label: `${d.weekday} ${d.day} · ${text}`, onlyRehearsal: s.kind === "LATIHAN" });
  }
  return out;
}

/** Sumbu tanggal: tanggal tiap hari Minggu di dalam periode. */
function sundays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from, n = 0; d <= to && n < 400; d = shiftDay(d, 1), n++) if (dateBits(d).sunday) out.push(d);
  return out;
}

/** Garis waktu satu orang: titik = tanggal bertugas; garis berwarna = jarak dari tugas sebelumnya (merah perlu jeda, kuning jeda singkat, hijau cukup). */
function Track({ r, from, to, today, suns }: { r: LoadRow; from: string; to: string; today: string; suns: string[] }) {
  const span = Math.max(1, dayGap(from, to));
  const pos = (iso: string) => Math.min(100, Math.max(0, (dayGap(from, iso) / span) * 100));
  const pts = points(r);
  return (
    <span className="relative block h-7" role="img" aria-label={pts.length ? `Bertugas ${pts.length} hari di periode ini` : "Tidak bertugas di periode ini"}>
      <span className="absolute inset-y-0 left-2 right-2">
        {suns.map((d) => <span key={d} className="absolute inset-y-0 w-px bg-[var(--line-2)]" style={{ left: `${pos(d)}%` }} aria-hidden="true" />)}
        <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--line)]" aria-hidden="true" />
        {today >= from && today <= to && <span className="absolute inset-y-0 w-px bg-[var(--primary)] opacity-60" style={{ left: `${pos(today)}%` }} aria-hidden="true" />}
        {pts.map((p, i) => {
          const st = LEVEL_STYLE[p.level];
          const prev = pts[i - 1];
          const x = pos(p.iso);
          if (prev) {
            const x0 = pos(prev.iso);
            return <span key={`s${p.iso}`} className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ left: `${x0}%`, width: `${x - x0}%`, background: st.dot, opacity: p.level === "WAJAR" ? 0.5 : 0.9 }} aria-hidden="true" />;
          }
          // tugas pertama di periode: tugas sebelumnya ada di luar periode, tampilkan potongan putus-putus dari tepi kiri
          return p.gap !== null && p.level !== "WAJAR" && x > 0
            ? <span key={`s${p.iso}`} className="absolute top-1/2 -translate-y-1/2 border-t-[3px] border-dashed" style={{ left: 0, width: `${x}%`, borderColor: st.dot }} aria-hidden="true" />
            : null;
        })}
        {pts.map((p) => {
          const st = LEVEL_STYLE[p.level];
          return <span key={`d${p.iso}`} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{ left: `${pos(p.iso)}%`, ...(p.onlyRehearsal ? { background: "#fff", borderColor: st.dot } : { background: st.dot, borderColor: "#fff" }) }}
            title={`${p.label}${p.gap === null ? "" : ` · ${p.gap} hari setelah tugas sebelumnya`}`} aria-hidden="true" />;
        })}
      </span>
    </span>
  );
}

/** Sumbu di atas daftar garis waktu: tanggal tiap hari Minggu. Di HP ikut menempel bersama keterangannya (lihat blok di atas daftar). */
function Axis({ from, to, suns }: { from: string; to: string; suns: string[] }) {
  const span = Math.max(1, dayGap(from, to));
  return (
    <div className={`${TL_GRID} px-1 pb-1 text-[10.5px] font-bold text-[var(--gold-ink)]`} aria-hidden="true">
      <span className="hidden md:block" />
      <span className="relative col-span-2 block h-4 md:col-span-1">
        <span className="absolute inset-y-0 left-2 right-2">
          {suns.map((d) => <span key={d} className="absolute -translate-x-1/2" style={{ left: `${(dayGap(from, d) / span) * 100}%` }}>{dateBits(d).day}</span>)}
        </span>
      </span>
      <span className="hidden md:block" />
    </div>
  );
}

/** Statistik ritme pelayanan: berapa ibadah tiap orang bertugas di satu bulan (atau rentang) dan seberapa rapat jaraknya, dengan rincian tanggal dan per tim. */
export default function LoadStats() {
  const def = monthRange(ymd(new Date()));
  const today = ymd(new Date());
  const [from, setFrom] = useState(def.from);
  const [to, setTo] = useState(def.to);
  const [team, setTeam] = useState("");
  const [sort, setSort] = useState("");
  const [level, setLevel] = useState<LoadLevel | "">("");
  const [rehearsal, setRehearsal] = useState(""); // "1" = latihan ikut dihitung
  const [q, setQ] = useState("");
  const search = useDebounced(q.trim());
  const [busy, setBusy] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false);
  const rows = useOpenRows();
  // Di HP kotak cari menempel di atas layar; sumbu tanggal menempel tepat di bawahnya, jadi tingginya diukur.
  const root = useRef<HTMLDivElement>(null);
  const [barH, setBarH] = useState(0);
  useEffect(() => {
    const bar = root.current?.querySelector<HTMLElement>('[role="search"]');
    if (!bar) return;
    const calc = () => setBarH(Math.round(bar.getBoundingClientRect().height));
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  const list = usePagedList<LoadRow, Extra>("/api/v1/reports/load", { from, to, team: team === ALL_PEOPLE ? "" : team, all: team === ALL_PEOPLE ? "1" : "", sort, search, level, rehearsal });
  const suns = sundays(from, to);
  const sum = list.data?.summary;
  const opts = list.data?.options;
  const rule = list.data?.rule ?? { ...DEFAULT_LOAD_RULE, isDefault: true };
  const dirty = !!(q || team || sort || level || rehearsal || from !== def.from || to !== def.to);
  const reset = () => { setQ(""); setTeam(""); setSort(""); setLevel(""); setRehearsal(""); setFrom(def.from); setTo(def.to); };

  async function download() {
    setBusy(true);
    try {
      const p = new URLSearchParams({ from, to, format: "xlsx" });
      if (team === ALL_PEOPLE) p.set("all", "1"); else if (team) p.set("team", team);
      if (sort) p.set("sort", sort);
      if (rehearsal) p.set("rehearsal", rehearsal);
      const r = await fetch(`/api/v1/reports/load?${p}`, { cache: "no-store" });
      if (!r.ok) {
        let msg = "Berkas belum bisa dibuat. Coba lagi sebentar lagi.";
        try { msg = (await r.json())?.error?.message ?? msg; } catch { /* bukan JSON */ }
        showNotice(msg, "Gagal mengunduh");
        return;
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "RITME_PELAYANAN.xlsx";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showToast("Berkas diunduh.");
    } catch {
      showNotice("Koneksi terputus saat membuat berkas. Coba lagi.", "Gagal mengunduh");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={root} className="flex flex-col gap-4">
      <FilterBar active={dirty} onReset={reset}>
        <FSearch value={q} onChange={setQ} placeholder="Nama pelayan" />
        <FMonth from={from} years={opts?.years} onRange={(f, t) => { setFrom(f); setTo(t); }} />
        <FSelect label="Tim" value={team} onChange={setTeam} allLabel={list.data?.scoped ? "Semua tim saya" : "Semua tim"}
          options={[...(opts?.teams ?? []).map((t) => ({ value: t.id, label: t.name })), ...(list.data?.canAll ? [{ value: ALL_PEOPLE, label: "Semua orang (semua tim)" }] : [])]} />
        <FSelect label="Hitung" value={rehearsal} onChange={setRehearsal} allLabel="Ibadah saja" options={[{ value: "1", label: "Ibadah dan latihan" }]} />
        <FSelect label="Urutan" value={sort} onChange={setSort} allLabel="Paling sering bertugas"
          options={[{ value: "tingkat", label: "Paling rapat dulu" }, { value: "sedikit", label: "Paling jarang bertugas" }, { value: "nama", label: "Nama A–Z" }]} />
      </FilterBar>
      {list.error && <Alert>{list.error}</Alert>}

      {sum && (
        <div className={`grid grid-cols-2 gap-3 ${rehearsal ? "md:grid-cols-6" : "md:grid-cols-5"}`}>
          <Stat label="Pelayan bertugas" value={sum.serving} />
          <Stat label="Ibadah di periode" value={sum.events} />
          {rehearsal && <Stat label="Latihan di periode" value={sum.rehearsals} />}
          <Stat label="Perlu jeda" value={sum.high} level="TINGGI" active={level === "TINGGI"} onClick={() => setLevel(level === "TINGGI" ? "" : "TINGGI")} />
          <Stat label="Jeda singkat" value={sum.medium} level="SEDANG" active={level === "SEDANG"} onClick={() => setLevel(level === "SEDANG" ? "" : "SEDANG")} />
          <Stat label="Belum bertugas" value={sum.idle} level="BELUM" active={level === "BELUM"} onClick={() => setLevel(level === "BELUM" ? "" : "BELUM")} />
        </div>
      )}

      <div className={listCard.replace("overflow-hidden", "overflow-clip")} aria-busy={list.loading}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--line-2)] px-4 py-3">
          <span className="text-[13px] font-bold text-[var(--ink-2)]">{list.total ? `${list.total} orang` : "Daftar pelayan"}</span>
          <div className="flex flex-wrap items-center gap-2 max-md:w-full">
            {list.data?.canEditRule && <button type="button" onClick={() => setRuleOpen(true)} className={`${btnGhost} !h-9 !px-3.5 text-[13px]`}>Atur batas</button>}
            <button type="button" onClick={download} disabled={busy || !sum} className={`${btnGhost} !h-9 !px-3.5 text-[13px]`}>{busy ? "Menyiapkan…" : "Unduh Excel"}</button>
          </div>
        </div>

        <div className="flex flex-col gap-2 px-4 py-3">
          <div className="flex flex-col gap-2 max-md:sticky max-md:z-10 max-md:-mx-4 max-md:-mt-3 max-md:border-b max-md:border-[var(--line-2)] max-md:bg-white max-md:px-4 max-md:pt-3" style={{ top: barH }}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[var(--ink-2)]">
            <span>Titik = tanggal bertugas{rehearsal ? " (titik kosong = hanya latihan)" : ""}, garis = jarak ke tugas sebelumnya. Klik nama untuk rincian.</span>
            {(["TINGGI", "SEDANG", "WAJAR", "BELUM"] as const).map((k) => (
              <span key={k} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: LEVEL_STYLE[k].dot }} aria-hidden="true" />{LEVEL_STYLE[k].label}</span>
            ))}
          </div>
          {level && (
            <p className="m-0 text-xs font-bold" style={{ color: LEVEL_STYLE[level].fg }}>
              Disaring: {LEVEL_STYLE[level].label}. <button type="button" className="underline" onClick={() => setLevel("")}>Tampilkan semua</button>
            </p>
          )}
          {!!list.items?.length && <Axis from={from} to={to} suns={suns} />}
          </div>

          {list.items === null && <p className="py-6 text-center text-sm text-[var(--ink-2)]">Memuat…</p>}
          {list.items?.length === 0 && (
            <p className="py-6 text-center text-sm font-semibold text-[var(--ink-2)]">{search || level ? "Tidak ada nama yang cocok." : "Tidak ada data untuk periode dan tim ini."}</p>
          )}

          {!!list.items?.length && (
            <div className="flex flex-col">
              <ul className="flex flex-col" aria-label="Ritme pelayanan, garis waktu">
                {list.items.map((r) => {
                  const on = rows.open.has(r.personId);
                  const panel = `ritme-${r.personId}`;
                  return (
                    <li key={r.personId} className="border-b border-[var(--line-2)] last:border-b-0">
                      <button type="button" onClick={() => rows.toggle(r.personId)} aria-expanded={on} aria-controls={panel}
                        className={`${TL_GRID} w-full items-center rounded-lg px-1 py-1.5 text-left hover:bg-[var(--bg)]`}>
                        <span className="flex min-w-0 items-center gap-1.5 md:order-1">
                          <span className={`flex-none text-sm font-bold text-[var(--ink-2)] transition-transform ${on ? "rotate-90" : ""}`} aria-hidden="true">›</span>
                          <span className="min-w-0 truncate text-sm font-bold">{r.name}</span>
                        </span>
                        <span className="flex justify-end md:order-3"><Count r={r} /></span>
                        <span className="col-span-2 md:order-2 md:col-span-1"><Track r={r} from={from} to={to} today={today} suns={suns} /></span>
                      </button>
                      {on && <PersonDetail r={r} id={panel} today={today} rule={rule} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

        </div>
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} noun="orang" />
      </div>

      <div className="flex flex-col gap-1.5 text-xs font-semibold leading-relaxed text-[var(--ink-2)]">
        <p className="m-0">
          {rehearsal
            ? "Yang dihitung ibadah yang sudah terbit dan tidak dibatalkan, ditambah latihannya (tiap orang yang wajib latihan dianggap hadir); rapat tidak ikut. Latihan menambah hari bertugas sehingga ikut menentukan jarak dan tingkat jeda, tetapi tidak menambah angka ibadah dan kursi."
            : "Yang dihitung hanya ibadah yang sudah terbit dan tidak dibatalkan; rapat dan latihan tidak ikut. Pilih Hitung → Ibadah dan latihan untuk menyertakan latihan."} Ini angka jadwal, bukan kehadiran sebenarnya.
        </p>
        <p className="m-0">Dua posisi di ibadah yang sama dihitung satu ibadah; Ibadah Minggu 1 dan 2 di hari yang sama juga dihitung satu ibadah. Jumlah per tim bisa lebih besar dari angka ibadah bila satu ibadah melibatkan orang yang sama di dua tim.</p>
        <p className="m-0">Tingkat jeda dari jarak ke tugas sebelumnya, bukan rata-rata: {loadRuleText(rule)}{rule.isDefault ? "" : " (batas ini sudah diatur, bukan angka bawaan)"}. Dua ibadah di hari yang sama tidak dianggap rapat. {rehearsal ? `Latihan tidak ikut aturan jarak itu (latihan Kamis dan Sabtu sebelum ibadah Minggu itu wajar), tetapi dinilai dari hari ke gereja: ${visitRuleText(rule)}. Hari yang sama dihitung satu kali datang; yang tampil yang terberat dari kedua aturan. ` : ""}Tugas sebelum periode ikut dilihat. Belum bertugas: tercatat bisa melayani di tim ini tetapi tidak dijadwalkan di periode ini.</p>
        {list.data?.scoped && <p className="m-0">Anda melihat tugas di tim Anda saja.{list.data?.canAll ? " Pilih \"Semua orang\" di filter Tim untuk melihat semua pelayan." : ""}</p>}
        {list.data?.truncated && <p className="m-0 text-[#6F4304]">Datanya terlalu banyak sehingga dipotong. Persempit periodenya.</p>}
      </div>
      {ruleOpen && sum && (
        <LoadRuleDialog rule={rule} onClose={() => setRuleOpen(false)} onSaved={list.reload} />
      )}
    </div>
  );
}
