"use client";

import { useState } from "react";
import { dayShort, hm, ymd } from "@/lib/ui";
import Collapse, { Chevron } from "@/components/ui/Collapse";
import { hMinus, isGladiKind, kindName } from "@/lib/rehearsalKind";

/**
 * Tab "Latihan" di rincian ibadah (kalender dan dialog Jadwal saya): satu bagian per sesi latihan yang bisa dilipat
 * (seperti tab Petugas). Isinya waktu, ruangan, TIM YANG LATIHAN (beserta jumlah orang), dan catatan.
 * Bawaan terlipat; terbuka bila sesi itu mewajibkan saya dan belum selesai, atau bila hanya ada satu sesi.
 */
export type RehSession = { id: string; seq: number; startsAt: string; endsAt: string; room: { name: string; external?: boolean }; rehKind?: string; note: string | null; participantIds?: string[]; teamLabel?: string; resultNote?: string | null };
type SeatMin = { id: string; teamTypeId: string; person: { id: string } | null };
type TeamMin = { teamTypeId: string; name: string };

/** Kursi yang wajib hadir di sesi ini (peserta diatur per sesi). */
export const sessionSeats = <S extends SeatMin>(r: Pick<RehSession, "participantIds">, seats: S[]): S[] =>
  seats.filter((s) => r.participantIds?.includes(s.id));

export const iAmInSession = (r: Pick<RehSession, "participantIds">, seats: SeatMin[], myPersonId: string | null) =>
  !!myPersonId && sessionSeats(r, seats).some((s) => s.person?.id === myPersonId);

/** Bentuk penanda; warnanya mengikuti tim (teamTone) atau emas untuk penanda umum. */
export const REH_BASE = "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold";
export const REH_PILL = `${REH_BASE} bg-[var(--gold-soft)] text-[#6F4304]`;
const TONES = [
  { bg: "#E3E9FB", fg: "#2A3A8C" }, { bg: "#DDF3E6", fg: "#14693B" }, { bg: "#FDE9D6", fg: "#8A4A0B" }, { bg: "#FBE1EC", fg: "#94224F" },
  { bg: "#EBE3FA", fg: "#5B33A3" }, { bg: "#D9F1F1", fg: "#0F5F63" }, { bg: "#F8EFC9", fg: "#6F5A04" }, { bg: "#FADDDD", fg: "#9B1C1C" },
];
/** Warna tim: urutan tim di acara, sehingga tim yang berbeda dalam satu acara tidak pernah kembar warna (sampai 8 tim). */
export const teamTone = (teams: TeamMin[], teamTypeId: string) => {
  const i = teams.findIndex((t) => t.teamTypeId === teamTypeId);
  const c = TONES[(i < 0 ? 0 : i) % TONES.length]!;
  return { background: c.bg, color: c.fg };
};

export default function RehearsalTab({ sessions, seats, teams, myPersonId, eventStartsAt, onOpen }: {
  sessions: RehSession[]; seats: SeatMin[]; teams: TeamMin[]; myPersonId: string | null; eventStartsAt?: string; onOpen?: (id: string) => void;
}) {
  const now = Date.now();
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const sorted = [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (sorted.length === 0) return <p className="m-0 text-[13px] text-[var(--ink-2)]">Belum ada sesi latihan untuk acara ini.</p>;
  return (
    <div className="flex flex-col gap-3">
      {sorted.map((r) => {
        const req = sessionSeats(r, seats);
        const joined = teams.map((t) => {
          const ss = req.filter((s) => s.teamTypeId === t.teamTypeId);
          return { t, total: ss.length, filled: ss.filter((s) => s.person).length };
        }).filter((x) => x.filled > 0);
        const gladi = isGladiKind(r.rehKind);
        const mine = iAmInSession(r, seats, myPersonId);
        const done = new Date(r.endsAt).getTime() < now;
        const open = openMap[r.id] ?? ((mine && !done) || sorted.length === 1);
        return (
          <div key={r.id} className={`flex flex-col ${done ? "opacity-75" : ""}`}>
            <button type="button" aria-expanded={open} onClick={() => setOpenMap((o) => ({ ...o, [r.id]: !open }))} className="flex w-full items-center gap-2.5 text-left">
              <span className="whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">{gladi ? kindName(r.rehKind) : `Latihan ${r.seq}`}</span>
              {eventStartsAt && <span className="whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-extrabold text-[var(--primary-ink)]">{hMinus(ymd(r.startsAt), ymd(eventStartsAt))}</span>}
              {mine && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
              <span className="h-px min-w-3 flex-1 bg-[#E8E4D6]" />
              <span className="whitespace-nowrap text-xs font-semibold text-[var(--ink-2)]">{dayShort(r.startsAt)} <Chevron open={open} /></span>
            </button>
            <Collapse open={open}>
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-bold">{dayShort(r.startsAt)}, {hm(r.startsAt)}–{hm(r.endsAt)} <span className="font-semibold text-[var(--ink-2)]">· {r.room.external ? `Di luar gereja: ${r.room.name}` : r.room.name}</span>{done && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[var(--bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink-2)]">Selesai</span>}</span>
                {mine && <span className="text-xs font-bold text-[var(--primary-ink)]">Saya wajib hadir</span>}
                {gladi
                  ? <span className="text-xs font-semibold text-[var(--ink-2)]">Gladi: semua petugas wajib hadir.</span>
                  : joined.length === 0
                  ? <span className="text-xs text-[var(--ink-2)]">Belum ada peserta wajib di sesi ini.</span>
                  : <div className="flex flex-wrap gap-1.5">{joined.map((j) => (
                      <span key={j.t.teamTypeId} className={REH_BASE} style={teamTone(teams, j.t.teamTypeId)}>{j.t.name} · {j.filled === j.total ? j.total : `${j.filled}/${j.total}`}</span>
                    ))}</div>}
                {r.note && <div className="rounded-lg bg-[var(--gold-soft)] px-3 py-2 text-[13px] font-semibold text-[#6F4304]">{r.note}</div>}
                {r.resultNote && <div className="flex flex-col gap-0.5 rounded-lg bg-[var(--bg)] px-3 py-2"><span className="text-[11px] font-semibold text-[var(--ink-2)]">Catatan hasil latihan</span><span className="whitespace-pre-line break-words text-[13px] font-bold">{r.resultNote}</span></div>}
                {onOpen && <button type="button" onClick={() => onOpen(r.id)} className="self-start rounded-lg py-1 text-left text-[13px] font-bold text-[var(--primary-ink)] hover:underline">Lihat siapa saja yang wajib hadir ›</button>}
              </div>
            </Collapse>
          </div>
        );
      })}
    </div>
  );
}
