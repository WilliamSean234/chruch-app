"use client";

import { useState } from "react";
import { askConfirm } from "@/components/ui/Confirm";
import Modal, { confirmDiscard, Field } from "./Modal";
import PasswordField, { genPassword, IssuedPassword } from "./PasswordField";
import { btnDanger, btnGhost, btnPrimary, callApi, errMsg, inputCls } from "@/components/jadwal/api";
import { ROLE_LABEL } from "@/lib/ui";

export type Opt = { id: string; name: string; groupName?: string | null }; // groupName: untuk posisi, kelompok rapat yang terhubung
export type Team = { id: string; name: string; isCommittee?: boolean; ministries: Opt[] };
export type PersonDto = {
  id: string; name: string; title: string | null; nickname?: string | null; aliases?: string[]; birthDate: string | null; age: number | null; gender: "L" | "P"; origin: "DALAM" | "LUAR"; originChurch: string | null;
  position: Opt; /** semua posisi di gereja, yang utama lebih dulu */ positions?: Opt[]; cgGroup: Opt | null; communities: Opt[]; ministries: { id: string; name: string; teamTypeId: string; teamName: string }[];
  account: { email: string; isActive: boolean; isOwner?: boolean; online?: boolean; mustChangePassword?: boolean; roleCodes?: string[]; teamTypeId?: string | null } | null;
  /** Kelompok rapat + jabatan; hanya dikirim server untuk Superadmin. */
  memberships?: { groupId: string; groupName: string; positions: string[] }[];
};
export type CgOpt = Opt & { leaders?: { id: string; name: string; title?: string | null }[] };
export type Lookups = { positions: Opt[]; cgs: CgOpt[]; communities: Opt[]; teams: Team[] };
export type Dup = { id: string; name: string; birthDate: string | null; position: string };

/** Daftar pilihan untuk formulir orang (posisi, CG, komunitas, tim beserta posisinya). null bila ada yang gagal dimuat. */
export async function fetchLookups(): Promise<Lookups | null> {
  const [p, c, m, t] = await Promise.all([
    callApi("GET", "/api/v1/lookups/positions"), callApi("GET", "/api/v1/lookups/cg-groups"),
    callApi("GET", "/api/v1/lookups/communities"), callApi("GET", "/api/v1/teams"),
  ]);
  if (!(p.ok && c.ok && m.ok && t.ok)) return null;
  const byName = (a: Opt, b: Opt) => a.name.localeCompare(b.name);
  return { positions: (p.data.items as Opt[]).sort(byName), cgs: (c.data.items as CgOpt[]).sort(byName), communities: (m.data.items as Opt[]).sort(byName), teams: (t.data.items as Team[]).filter((x) => !x.isCommittee) }; // tim panitia hanya ada di acara, bukan pelayanan orang
}

/** Isian data satu orang. Dipakai formulir satu orang dan panel ubah banyak orang. */
export type PersonDraft = {
  name: string; title: string; nickname: string; aliasText: string; gender: "L" | "P" | ""; birth: string; positionIds: string[]; cgId: string;
  origin: "DALAM" | "LUAR"; church: string; comm: string[]; mins: string[];
};
export function draftFromPerson(person: PersonDto | null, lookups: Lookups): PersonDraft {
  return {
    name: person?.name ?? "", title: person?.title ?? "", nickname: person?.nickname ?? "", aliasText: (person?.aliases ?? []).join(", "),
    gender: person?.gender ?? "", birth: person?.birthDate ?? "",
    positionIds: person ? (person.positions ?? [person.position]).map((x) => x.id) : [lookups.positions.find((x) => x.name === "Jemaat")?.id ?? lookups.positions[0]?.id].flatMap((x) => (x ? [x] : [])),
    cgId: person?.cgGroup?.id ?? "", origin: person?.origin ?? "DALAM", church: person?.originChurch ?? "",
    comm: (person?.communities.map((c) => c.id) ?? []).sort(), mins: (person?.ministries.map((m) => m.id) ?? []).sort(),
  };
}
/** Tanda isi isian, untuk mengetahui ada yang berubah atau tidak. */
export const draftSig = (d: PersonDraft) => JSON.stringify([d.name, d.title, d.nickname, d.aliasText, d.gender, d.birth, [...d.positionIds].sort(), d.cgId, d.origin, d.church, [...d.comm].sort(), [...d.mins].sort()]);
/** Pesan masalah isian (null bila boleh disimpan). */
export function draftProblem(d: PersonDraft): string | null {
  if (!d.name.trim()) return "Nama wajib diisi.";
  if (!d.gender) return "Pilih jenis kelamin.";
  if (d.positionIds.length === 0) return "Pilih sedikitnya satu posisi di gereja.";
  if (d.origin === "LUAR" && !d.church.trim()) return "Isi gereja asal untuk orang dari luar.";
  return null;
}
export const draftBody = (d: PersonDraft, isEdit: boolean, confirmDuplicate?: boolean) => ({
  name: d.name.trim(), title: d.title.trim() || null, nickname: d.nickname.trim() || null, aliases: isEdit ? d.aliasText.split(",").map((x) => x.trim()).filter(Boolean) : undefined,
  gender: d.gender, birthDate: d.birth || null, positionIds: d.positionIds, cgGroupId: d.cgId || null,
  origin: d.origin, originChurch: d.origin === "LUAR" ? d.church.trim() : null, communityIds: d.comm, ministryIds: d.mins,
  confirmDuplicate: confirmDuplicate || undefined,
});
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Semua isian data orang (tanpa akun login). `compact`: untuk panel sempit, kolomnya lebih sedikit. */
export function PersonFields({ draft, onChange, lookups, scope, isEdit, compact, autoFocusName }: {
  draft: PersonDraft; onChange: (patch: Partial<PersonDraft>) => void; lookups: Lookups; scope: string[] | null; isEdit: boolean; compact?: boolean; autoFocusName?: boolean;
}) {
  const teamOpen = (teamId: string) => scope === null || scope.includes(teamId);
  const three = compact ? "sm:grid-cols-2" : "sm:grid-cols-3";
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_120px]">
        <Field label="Nama"><input className={inputCls} value={draft.name} onChange={(e) => onChange({ name: e.target.value })} autoFocus={autoFocusName} maxLength={120} /></Field>
        <Field label="Gelar" hint="mis. Pdt., Ps."><input className={inputCls} value={draft.title} onChange={(e) => onChange({ title: e.target.value })} maxLength={20} /></Field>
      </div>
      <div className={`grid grid-cols-1 gap-4 ${isEdit ? "sm:grid-cols-2" : ""}`}>
        <Field label="Nama panggilan" hint="Tampil di jadwal yang dibagikan, mis. Ko Yosi"><input className={inputCls} value={draft.nickname} onChange={(e) => onChange({ nickname: e.target.value })} maxLength={40} /></Field>
        {isEdit && <Field label="Ejaan lain di file jadwal" hint="Pisahkan dengan koma. Terisi otomatis saat Anda mencocokkan nama di upload jadwal."><input className={inputCls} value={draft.aliasText} onChange={(e) => onChange({ aliasText: e.target.value })} /></Field>}
      </div>
      <div className={`grid grid-cols-1 gap-4 ${three}`}>
        <Field label="Jenis kelamin">
          <select className={inputCls} value={draft.gender} onChange={(e) => onChange({ gender: e.target.value as "L" | "P" | "" })}>
            <option value="">Pilih…</option><option value="L">Laki-laki</option><option value="P">Perempuan</option>
          </select>
        </Field>
        <Field label="Tanggal lahir"><input type="date" className={inputCls} value={draft.birth} onChange={(e) => onChange({ birth: e.target.value })} /></Field>
        <fieldset className="col-span-full flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-bold">Posisi di gereja <span className="font-medium text-[var(--ink-2)]">(boleh lebih dari satu, mis. Pembina dan Hamba Tuhan)</span></legend>
          <div className="flex flex-wrap gap-2">
            {lookups.positions.map((x) => {
              const on = draft.positionIds.includes(x.id);
              // minimal satu posisi tetap terpilih
              return <Chip key={x.id} on={on} onClick={() => { if (on && draft.positionIds.length === 1) return; onChange({ positionIds: toggle(draft.positionIds, x.id) }); }}>{x.name}{x.groupName ? " ⇄" : ""}</Chip>;
            })}
          </div>
          {lookups.positions.some((x) => x.groupName) && (() => {
            // ⇄ = posisi yang terhubung ke kelompok: otomatis masuk kelompoknya bila dipilih, dan keluar bila dilepas
            const g = [...new Set(lookups.positions.filter((x) => x.groupName && draft.positionIds.includes(x.id)).map((x) => x.groupName!))];
            return <span className="text-xs font-medium text-[var(--ink-2)]">{g.length ? `Otomatis jadi anggota kelompok ${g.join(", ")}. Bila posisi ini dilepas, ia juga keluar dari kelompok.` : "Tanda ⇄ = posisi yang otomatis memasukkan orangnya ke kelompok."}</span>;
          })()}
        </fieldset>
      </div>
      <div className={`grid grid-cols-1 gap-4 ${three}`}>
        <Field label="Kelompok CG">
          <select className={inputCls} value={draft.cgId} onChange={(e) => onChange({ cgId: e.target.value })}>
            <option value="">— Tidak ada —</option>
            {lookups.cgs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Asal">
          <select className={inputCls} value={draft.origin} onChange={(e) => onChange({ origin: e.target.value as "DALAM" | "LUAR" })}>
            <option value="DALAM">Jemaat dalam</option><option value="LUAR">Dari luar</option>
          </select>
        </Field>
        {draft.origin === "LUAR" && <Field label="Gereja asal"><input className={inputCls} value={draft.church} onChange={(e) => onChange({ church: e.target.value })} maxLength={120} /></Field>}
      </div>

      {lookups.communities.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-bold">Komunitas</legend>
          <div className="flex flex-wrap gap-2">
            {lookups.communities.map((c) => <Chip key={c.id} on={draft.comm.includes(c.id)} onClick={() => onChange({ comm: toggle(draft.comm, c.id) })}>{c.name}</Chip>)}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
        <legend className="px-1 text-[13px] font-bold">Bisa melayani sebagai</legend>
        {lookups.teams.map((t) => (
          <div key={t.id} className="flex flex-col gap-1.5">
            <span className="text-[11.5px] font-extrabold tracking-[0.07em] text-[var(--gold-ink)]">{t.name.toUpperCase()}{teamOpen(t.id) ? "" : " · bukan tim Anda"}</span>
            <div className="flex flex-wrap gap-2">
              {t.ministries.length === 0 && <span className="text-xs text-[var(--ink-2)]">Belum ada posisi.</span>}
              {t.ministries.map((m) => <Chip key={m.id} on={draft.mins.includes(m.id)} disabled={!teamOpen(t.id)} onClick={() => onChange({ mins: toggle(draft.mins, m.id) })}>{m.name}</Chip>)}
            </div>
          </div>
        ))}
      </fieldset>
    </div>
  );
}

/** Tambah / ubah satu orang beserta pelayanannya. Akun login diatur di bagian bawah (khusus yang berhak). */
export default function PersonForm({ person, lookups, scope, canAccount, isSuper, onSaved, onRefresh, onClose }: {
  person: PersonDto | null; lookups: Lookups; scope: string[] | null; canAccount: boolean; isSuper: boolean; onSaved: () => void; onRefresh: () => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<PersonDraft>(() => draftFromPerson(person, lookups));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[]>([]);

  const [initialSig] = useState(() => draftSig(draft));
  const dirty = draftSig(draft) !== initialSig; // ada isian yang belum disimpan
  const cancel = async () => { if (await confirmDiscard(dirty)) onClose(); };

  async function save(confirmDuplicate = false) {
    const problem = draftProblem(draft);
    if (problem) return setError(problem);
    setBusy(true); setError(""); setDups([]);
    const body = draftBody(draft, !!person, confirmDuplicate);
    const r = person ? await callApi("PUT", `/api/v1/persons/${person.id}`, body) : await callApi("POST", "/api/v1/persons", body);
    setBusy(false);
    if (r.ok) { onSaved(); return; }
    if (r.data?.error?.code === "DUPLICATE_PERSON") setDups(r.data.error.details?.matches ?? []);
    setError(errMsg(r.data));
  }

  async function remove() {
    if (!person || !(await askConfirm(`Hapus ${person.name}? Akun loginnya (bila ada) ikut dinonaktifkan.`))) return;
    setBusy(true); setError("");
    const r = await callApi("DELETE", `/api/v1/persons/${person.id}`);
    setBusy(false);
    if (r.ok) onSaved(); else setError(errMsg(r.data));
  }

  return (
    <Modal wide title={person ? `Ubah ${person.name}` : "Tambah orang"} onClose={onClose} dirty={dirty} footer={
      <>
        {person && isSuper && <button type="button" onClick={remove} disabled={busy} className={`${btnDanger} mr-auto`}>Hapus orang</button>}
        <button type="button" className={btnGhost} onClick={() => void cancel()}>Batal</button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => save()}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </>
    }>
      <div className="flex flex-col gap-5">
        <PersonFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} lookups={lookups} scope={scope} isEdit={!!person} autoFocusName={!person} />

        {error && <p className="rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]" role="alert">{error}</p>}
        {dups.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {dups.map((m) => (
              <div key={m.id} className="rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><b>{m.name}</b> <span className="text-xs text-[var(--ink-2)]">· {m.position}{m.birthDate ? ` · lahir ${m.birthDate}` : ""}</span></div>
            ))}
            <button type="button" disabled={busy} onClick={() => save(true)} className="h-10 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] text-sm font-bold text-[#6F4304] hover:bg-[#FFF5DC]">Bukan mereka, tetap simpan</button>
          </div>
        )}

        {person && canAccount && <AccountSection person={person} teams={lookups.teams} isSuper={isSuper} onChanged={onRefresh} />}
      </div>
    </Modal>
  );
}

export const Chip = ({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" role="checkbox" aria-checked={on} disabled={disabled} onClick={onClick}
    className={`h-9 rounded-full border px-3.5 text-[13px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[#D0D3E8] bg-white text-[var(--ink-2)] hover:bg-[#f3f4f9]"}`}>
    {on ? "✓ " : ""}{children}
  </button>
);

/** Akun login: dibuat, diubah rolenya, direset kata sandinya, atau dinonaktifkan terpisah dari data orang. */
function AccountSection({ person, teams, isSuper, onChanged }: { person: PersonDto; teams: Team[]; isSuper: boolean; onChanged: () => void }) {
  const [acc, setAcc] = useState(person.account);
  const [mode, setMode] = useState<"view" | "create" | "role" | "reset" | "email">("view");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("NONE");
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null); // kata sandi yang baru dibuat/direset, untuk dicatat
  const roles = ["NONE", ...(acc?.roleCodes?.includes("PENJADWAL") ? ["PENJADWAL"] : []), "ADMIN_TIM", "ADMIN_JEMAAT", "ADMIN_RUANGAN", "PENULIS_RENUNGAN", "PETUGAS_ABSEN", "PELAYAN", ...(isSuper ? ["PENGAWAS", "SUPERADMIN"] : [])];
  const roleLabel = (c: string) => (c === "NONE" ? "Tanpa role (hanya melihat jadwal)" : ROLE_LABEL[c] ?? c);
  const accRoles = acc?.roleCodes ?? [];
  const roleText = accRoles.length ? accRoles.map((c) => ROLE_LABEL[c] ?? c).join(", ") : "Tanpa role (hanya melihat jadwal)";
  const lockedSuper = (accRoles.includes("SUPERADMIN") && !isSuper) || !!acc?.isOwner; // hanya Superadmin yang boleh mengubah akun Superadmin; akun utama hanya oleh pemiliknya (lewat Kelola akun)
  const teamName = (id: string | null | undefined) => teams.find((t) => t.id === id)?.name;
  const isEbmTeam = role === "ADMIN_TIM" && /\bebm\b/i.test(teamName(teamId) ?? "");
  const roleBody = () => ({ roleCodes: role === "NONE" ? [] : [role], teamTypeId: role === "ADMIN_TIM" ? teamId || null : null });

  function open(m: "create" | "role" | "reset" | "email") {
    setError(""); setNote(""); setIssued(null); setPassword(m === "create" || m === "reset" ? genPassword() : "");
    if (m === "email") setEmail(acc?.email ?? "");
    if (m === "role") { setRole(accRoles.find((c) => c !== "NONE") ?? "NONE"); setTeamId(acc?.teamTypeId ?? ""); }
    setMode(m);
  }
  async function send(method: string, body: unknown, after: () => void) {
    setBusy(true); setError(""); setNote("");
    const r = await callApi(method, `/api/v1/persons/${person.id}/account`, body);
    setBusy(false);
    if (!r.ok) return setError(r.data?.error?.code === "VALIDATION" ? "Periksa isian (email harus valid, kata sandi minimal 8 karakter)." : errMsg(r.data));
    after(); onChanged();
  }
  const create = () =>
    send("POST", { email, password, ...roleBody() }, () => {
      setAcc({ email, isActive: true, mustChangePassword: true, roleCodes: role === "NONE" ? [] : [role], teamTypeId: role === "ADMIN_TIM" ? teamId : null });
      setMode("view"); setIssued({ email, password }); setPassword(""); setNote("Akun dibuat. Berikan email dan kata sandi awal ke orangnya; ia akan diminta membuat kata sandi baru saat pertama masuk.");
    });
  const saveRole = () =>
    send("PATCH", roleBody(), () => {
      if (acc) setAcc({ ...acc, roleCodes: role === "NONE" ? [] : [role], teamTypeId: role === "ADMIN_TIM" ? teamId : null });
      setMode("view"); setNote("Role diperbarui. Berlaku saat orang itu masuk lagi.");
    });
  const saveEmail = () =>
    send("PATCH", { email: email.trim() }, () => {
      if (acc) setAcc({ ...acc, email: email.trim().toLowerCase() });
      setMode("view"); setNote("Email akun diubah. Pakai email baru ini untuk masuk; kata sandi dan role tidak berubah.");
    });
  const reset = () =>
    send("PATCH", { newPassword: password }, () => {
      if (acc) setAcc({ ...acc, mustChangePassword: true });
      setMode("view"); setIssued({ email: acc?.email ?? "", password }); setPassword(""); setNote("Kata sandi direset. Berikan kata sandi sementara ini ke orangnya; ia akan diminta menggantinya saat masuk.");
    });
  const toggle = async (on: boolean) => {
    const ok = on
      ? await askConfirm(`Aktifkan kembali akun ${acc?.email}? ${person.name} bisa masuk lagi.`, { confirmLabel: "Aktifkan" })
      : await askConfirm(`Nonaktifkan akun ${acc?.email}? ${person.name} tidak bisa masuk lagi.`);
    if (!ok) return;
    void send("PATCH", { isActive: on }, () => { if (acc) setAcc({ ...acc, isActive: on }); setNote(on ? "Akun diaktifkan kembali." : ""); });
  };

  const passwordField = (hint: string) => <PasswordField label="Kata sandi awal" hint={hint} value={password} onChange={setPassword} />;
  const roleFields = (
    <>
      <Field label="Role">
        <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((c) => <option key={c} value={c}>{roleLabel(c)}</option>)}</select>
      </Field>
      {role === "ADMIN_TIM" && (
        <Field label="Tim yang dikelola">
          <select className={inputCls} value={teamId} onChange={(e) => setTeamId(e.target.value)}><option value="">Pilih tim…</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Field>
      )}
      {isEbmTeam && (
        <p className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-3 text-xs font-medium leading-relaxed text-[var(--ink-2)]">Admin Tim EBM otomatis menjadi anggota kelompok EBM dengan jabatan Pengelola Kelompok (akses penuh): menjadwalkan rapat, menulis dan memfinalkan notulen, serta mengelola anggota kelompok.</p>
      )}
    </>
  );
  const actions = (primary: string, onPrimary: () => void, disabled: boolean) => (
    <div className="flex gap-2">
      <button type="button" className={btnPrimary} disabled={busy || disabled} onClick={onPrimary}>{primary}</button>
      <button type="button" className={btnGhost} onClick={() => { setMode("view"); setError(""); }}>Batal</button>
    </div>
  );
  const link = "rounded-lg px-3 py-1.5 text-xs font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)] disabled:opacity-50";

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] p-4">
      <h3 className="text-[13px] font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">Akun login</h3>

      {acc && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span>{acc.email}</span>
            <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${acc.isActive ? "bg-[#E3F4E8] text-[#1B6B34]" : "bg-[#ECEEF4] text-[#565b76]"}`}>{acc.isActive ? "Aktif" : "Nonaktif"}</span>
            {acc.mustChangePassword && <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2.5 py-0.5 text-xs font-bold text-[#6F4304]">Belum ganti kata sandi</span>}
          </div>
          <p className="text-sm font-medium text-[var(--ink-2)]">Role: {roleText}{acc.teamTypeId && teamName(acc.teamTypeId) ? ` · ${teamName(acc.teamTypeId)}` : ""}</p>
          {mode === "view" && !lockedSuper && (
            <div className="-ml-3 flex flex-wrap gap-1">
              <button type="button" className={link} disabled={busy} onClick={() => open("role")}>Ubah role</button>
              <button type="button" className={link} disabled={busy} onClick={() => open("email")}>Ubah email</button>
              <button type="button" className={link} disabled={busy} onClick={() => open("reset")}>Reset kata sandi</button>
              {acc.isActive
                ? <button type="button" onClick={() => toggle(false)} disabled={busy} className="rounded-lg px-3 py-1.5 text-xs font-bold text-[#9B1C1C] hover:bg-[#FFF5F5]">Nonaktifkan</button>
                : <button type="button" className={link} disabled={busy} onClick={() => toggle(true)}>Aktifkan kembali</button>}
            </div>
          )}
          {lockedSuper && <p className="text-xs font-medium text-[var(--ink-2)]">{acc?.isOwner ? "Akun Superadmin utama hanya bisa diubah oleh pemiliknya sendiri, lewat Pengaturan > Kelola akun." : "Akun Superadmin hanya bisa diubah oleh Superadmin."}</p>}
        </div>
      )}

      {acc && mode === "role" && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{roleFields}</div>
          {actions("Simpan role", saveRole, role === "ADMIN_TIM" && !teamId)}
        </div>
      )}
      {acc && mode === "email" && (
        <div className="flex flex-col gap-3">
          <Field label="Email baru"><input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
          {actions("Simpan email", saveEmail, !email.trim() || email.trim().toLowerCase() === acc.email.toLowerCase())}
        </div>
      )}
      {acc && mode === "reset" && (
        <div className="flex flex-col gap-3">
          {passwordField("Minimal 8 karakter. Orangnya wajib menggantinya saat masuk.")}
          {actions("Reset kata sandi", reset, password.length < 8)}
        </div>
      )}

      {!acc && mode === "create" && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Email"><input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
            {passwordField("Minimal 8 karakter. Orangnya akan diminta menggantinya saat pertama masuk.")}
            {roleFields}
          </div>
          {actions("Buat akun", create, !email || password.length < 8 || (role === "ADMIN_TIM" && !teamId))}
        </div>
      )}
      {!acc && mode === "view" && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-[var(--ink-2)]">Belum punya akun. Tanpa akun, orang ini tetap bisa dijadwalkan.</span>
          <button type="button" className={btnGhost} onClick={() => open("create")}>Buat akun</button>
        </div>
      )}

      {note && <p className="rounded-xl bg-[#F3F4FB] px-3.5 py-2.5 text-sm font-medium text-[var(--primary-ink)]">{note}</p>}
      {issued && <IssuedPassword email={issued.email} password={issued.password} />}
      {error && <p className="text-sm font-semibold text-[#9B1C1C]" role="alert">{error}</p>}
    </section>
  );
}
