"use client";

import { teamTone } from "@/components/calendar/RehearsalTab";

type Seat = { assignmentId: string; teamTypeId: string; label: string; person: { id: string; name: string } };
type Team = { teamTypeId: string; name: string };

/**
 * Pilih siapa yang wajib hadir di SATU sesi latihan: ketuk nama tim untuk memilih semuanya, atau ketuk nama orang satu per satu.
 * Tombol kecil "Kosongkan" baru muncul bila seluruh tim sudah terpilih. Tim yang tidak boleh diubah pengguna ditampilkan redup.
 */
export default function RehearsalParticipants({ teams, seats, value, onChange, canEdit }: {
  teams: Team[]; seats: Seat[]; value: string[]; onChange: (ids: string[]) => void; canEdit: (teamTypeId: string) => boolean;
}) {
  const on = new Set(value);
  const groups = teams.map((t) => ({ t, list: seats.filter((s) => s.teamTypeId === t.teamTypeId) })).filter((g) => g.list.length > 0);
  const chosen = seats.filter((s) => on.has(s.assignmentId)).length;
  const set = (list: Seat[], v: boolean) => {
    const next = new Set(value);
    for (const s of list) if (canEdit(s.teamTypeId)) { if (v) next.add(s.assignmentId); else next.delete(s.assignmentId); }
    onChange([...next]);
  };

  return (
    <fieldset className="col-span-2 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <legend className="float-left p-0 text-[13px] font-bold">Wajib hadir</legend>
        <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--primary-ink)]">{chosen} dari {seats.length}</span>
      </div>
      {groups.length === 0 && <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Belum ada petugas yang terjadwal. Isi dulu kursi di tab Petugas; posisi yang wajib latihan secara bawaan otomatis ikut.</p>}
      {groups.map(({ t, list }) => {
        const editable = canEdit(t.teamTypeId);
        const n = list.filter((s) => on.has(s.assignmentId)).length;
        const full = n === list.length;
        return (
          <div key={t.teamTypeId} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <button type="button" disabled={!editable || full} onClick={() => set(list, true)} aria-label={full ? `${t.name}: semua sudah dipilih` : `Pilih semua ${t.name}`}
                style={full ? teamTone(teams, t.teamTypeId) : undefined}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-extrabold disabled:cursor-default ${full ? "border-transparent" : "border-dashed border-[#B9BDDA] text-[var(--ink)] hover:bg-[var(--primary-soft)] disabled:opacity-60 disabled:hover:bg-transparent"}`}>
                <span aria-hidden="true">{full ? "✓" : "＋"}</span>{t.name.replace(/^tim\s+/i, "")}<span className="font-semibold tabular-nums opacity-70">{n}/{list.length}</span>
              </button>
              {full && editable && (
                <button type="button" onClick={() => set(list, false)} className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink-2)] hover:bg-[var(--bg)] hover:text-[#9B1C1C]">✕ Kosongkan</button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {list.map((s) => {
                const sel = on.has(s.assignmentId);
                return (
                  <button key={s.assignmentId} type="button" aria-pressed={sel} disabled={!editable} onClick={() => set([s], !sel)}
                    title={editable ? undefined : "Tim ini diatur oleh yang berwenang"}
                    style={sel ? teamTone(teams, t.teamTypeId) : undefined}
                    className={`inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold disabled:cursor-not-allowed disabled:opacity-60 ${sel ? "border-transparent" : "border-[var(--line)] bg-white text-[var(--ink-2)]"}`}>
                    <span aria-hidden="true" className="text-[12px]">{sel ? "✓" : "○"}</span>
                    <span className="truncate">{s.person.name}</span>
                    <span className="truncate text-[11.5px] font-semibold opacity-70">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
