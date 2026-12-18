"use client";

import { dayShort, hm } from "@/lib/ui";

/**
 * Tab "Latihan" di rincian ibadah (kalender dan dialog Jadwal saya): satu kartu per sesi latihan,
 * berisi waktu, ruangan, TIM YANG LATIHAN (penanda emas, beserta jumlah orang) dan tim yang tidak ikut.
 */
export type RehSession = { id: string; seq: number; startsAt: string; endsAt: string; room: { name: string }; note: string | null; teamTypeIds?: string[]; teamLabel?: string; resultNote?: string | null };
type SeatMin = { teamTypeId: string; rehearsalRequired: boolean; person: { id: string } | null };
type TeamMin = { teamTypeId: string; name: string };

/** Kursi yang wajib hadir di sesi ini: wajib latihan, dan timnya ikut (sesi tanpa batas tim = semua tim). */
export const sessionSeats = <S extends SeatMin>(r: Pick<RehSession, "teamTypeIds">, seats: S[]): S[] =>
  seats.filter((s) => s.rehearsalRequired && (!r.teamTypeIds?.length || r.teamTypeIds.includes(s.teamTypeId)));

export const iAmInSession = (r: Pick<RehSession, "teamTypeIds">, seats: SeatMin[], myPersonId: string | null) =>
  !!myPersonId && sessionSeats(r, seats).some((s) => s.person?.id === myPersonId);

export const REH_PILL = "whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]";

export default function RehearsalTab({ sessions, seats, teams, myPersonId, onOpen }: {
  sessions: RehSession[]; seats: SeatMin[]; teams: TeamMin[]; myPersonId: string | null; onOpen?: (id: string) => void;
}) {
  const now = Date.now();
  const sorted = [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (sorted.length === 0) return <p className="m-0 text-[13px] text-[var(--ink-2)]">Belum ada sesi latihan untuk acara ini.</p>;
  return (
    <div className="flex flex-col gap-3">
      {sorted.map((r) => {
        const req = sessionSeats(r, seats);
        const joined = teams.map((t) => {
          const ss = req.filter((s) => s.teamTypeId === t.teamTypeId);
          return { t, total: ss.length, filled: ss.filter((s) => s.person).length };
        }).filter((x) => x.total > 0);
        const out = teams.filter((t) => !joined.some((j) => j.t.teamTypeId === t.teamTypeId));
        const mine = iAmInSession(r, seats, myPersonId);
        const done = new Date(r.endsAt).getTime() < now;
        const inner = (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-extrabold">Latihan {r.seq}</span>
              {mine && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya wajib hadir</span>}
              {done && <span className="whitespace-nowrap rounded-full bg-[var(--bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink-2)]">Selesai</span>}
              {onOpen && <span aria-hidden="true" className="ml-auto text-base font-bold text-[var(--ink-2)]">›</span>}
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-bold">{dayShort(r.startsAt)}, {hm(r.startsAt)}–{hm(r.endsAt)}</span>
              <span className="text-[13px] font-semibold text-[var(--ink-2)]">{r.room.name}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">Tim yang latihan</span>
              {joined.length === 0
                ? <span className="text-[13px] text-[var(--ink-2)]">Belum ada posisi yang ditandai wajib latihan.</span>
                : <div className="flex flex-wrap gap-1.5">{joined.map((j) => (
                    <span key={j.t.teamTypeId} className={REH_PILL}>{j.t.name} · {j.filled === j.total ? `${j.total} orang` : `${j.filled}/${j.total} terisi`}</span>
                  ))}</div>}
              {out.length > 0 && joined.length > 0 && <span className="text-xs font-medium text-[var(--ink-2)]">Tidak ikut: {out.map((t) => t.name).join(", ")}</span>}
            </div>
            {r.note && <div className="rounded-lg bg-[var(--gold-soft)] px-3 py-2 text-[13px] font-semibold text-[#6F4304]">{r.note}</div>}
            {r.resultNote && <div className="flex flex-col gap-0.5 rounded-lg bg-[var(--bg)] px-3 py-2"><span className="text-[11px] font-semibold text-[var(--ink-2)]">Catatan hasil latihan</span><span className="whitespace-pre-line break-words text-[13px] font-bold">{r.resultNote}</span></div>}
          </>
        );
        const cls = `flex flex-col gap-2.5 rounded-xl border border-[var(--line)] bg-white p-3.5 text-left ${done ? "opacity-75" : ""}`;
        return onOpen
          ? <button key={r.id} type="button" onClick={() => onOpen(r.id)} className={`${cls} hover:bg-[var(--bg)]`} title="Lihat siapa saja yang wajib hadir">{inner}</button>
          : <div key={r.id} className={cls}>{inner}</div>;
      })}
    </div>
  );
}
