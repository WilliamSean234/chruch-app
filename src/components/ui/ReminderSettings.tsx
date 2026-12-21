"use client";

import { useEffect, useState } from "react";
import { callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { DAY_NAMES, MAX_NUDGE_DATE } from "@/lib/nudgeRules";

type Setting = { on: boolean; day: number; time: string };
type Data = { attendance: Setting | null; draft: Setting | null };

const field = "flex h-11 flex-1 items-center justify-between gap-2 rounded-xl border border-[#D0D3E8] bg-white px-3 text-sm";
const input = "min-w-0 bg-transparent text-right font-bold outline-none";

/** Satu pengingat: judul dan saklar, lalu satu baris hari/tanggal dan jam. Tombol Simpan hanya muncul bila ada yang diubah. */
function Card({ title, kind, saved, dayLabel, days, onSaved }: {
  title: string; kind: "attendance" | "draft"; saved: Setting; dayLabel: string; days: { value: number; label: string }[]; onSaved: () => void;
}) {
  const [v, setV] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(saved), [saved]);
  const dirty = v.on !== saved.on || v.day !== saved.day || v.time !== saved.time;
  const save = async () => {
    setBusy(true);
    const r = await callApi("PUT", "/api/v1/me/reminders", { kind, ...v });
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    showToast("Pengingat disimpan");
    onSaved();
  };
  return (
    <div className="flex flex-col gap-3 rounded-[20px] border border-[var(--line)] bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-extrabold">{title}</span>
        <button type="button" role="switch" aria-checked={v.on} aria-label={title} onClick={() => setV({ ...v, on: !v.on })}
          className={`relative h-6 w-11 flex-none rounded-full transition-colors ${v.on ? "bg-[var(--primary)]" : "bg-[#C9CCDD]"}`}>
          <span className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${v.on ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>
      {v.on && (
        <div className="flex gap-2">
          <label className={field}><span className="text-[var(--ink-2)]">{dayLabel}</span>
            <select className={input} value={v.day} onChange={(e) => setV({ ...v, day: Number(e.target.value) })}>{days.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select>
          </label>
          <label className={field}><span className="text-[var(--ink-2)]">Jam</span>
            <input type="time" className={input} value={v.time} onChange={(e) => e.target.value && setV({ ...v, time: e.target.value })} />
          </label>
        </div>
      )}
      {dirty && <button type="button" disabled={busy} onClick={save} className="h-11 self-start rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">Simpan</button>}
    </div>
  );
}

const WEEK = DAY_NAMES.map((label, value) => ({ value, label }));
const DATES = Array.from({ length: MAX_NUDGE_DATE }, (_, i) => ({ value: i + 1, label: String(i + 1) }));

/** Pengingat terjadwal yang boleh diatur akun ini. Tidak tampil sama sekali bila akun tidak berhak atas satu pun. */
export default function ReminderSettings() {
  const [data, setData] = useState<Data | null>(null);
  const load = async () => { const r = await callApi("GET", "/api/v1/me/reminders"); if (r.ok) setData(r.data); };
  useEffect(() => { void load(); }, []);
  if (!data || (!data.attendance && !data.draft)) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2.5"><span className="text-xs font-extrabold tracking-[0.07em] text-[#8A6119]">PENGINGAT</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>
      {data.attendance && <Card title="Pengingat isi kehadiran" kind="attendance" saved={data.attendance} dayLabel="Hari" days={WEEK} onSaved={load} />}
      {data.draft && <Card title="Pengingat acara belum terbit" kind="draft" saved={data.draft} dayLabel="Tanggal" days={DATES} onSaved={load} />}
    </section>
  );
}
