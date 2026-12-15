"use client";

import { useState } from "react";
import Modal, { Field } from "@/components/master/Modal";
import { showToast } from "@/components/ui/Toast";
import { btnGhost, btnPrimary, callApi, errMsg, inputCls } from "./api";
import { DEFAULT_LOAD_RULE, LOAD_LIMITS, loadRuleError, loadRuleText, VISIT_WINDOW, visitRuleText, type LoadRuleInfo } from "@/lib/loadStats";
import { LEVEL_STYLE } from "./LoadHint";

/** Dialog "Atur batas jeda": dua angka hari antar ibadah, dan dua angka hari ke gereja per 7 hari (dipakai saat latihan ikut dihitung). */
export default function LoadRuleDialog({ rule, onClose, onSaved }: { rule: LoadRuleInfo; onClose: () => void; onSaved: () => void }) {
  const [high, setHigh] = useState(String(rule.highDays));
  const [medium, setMedium] = useState(String(rule.mediumDays));
  const [busyV, setBusyV] = useState(String(rule.busyVisits));
  const [highV, setHighV] = useState(String(rule.highVisits));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const next = { highDays: Number(high.trim()), mediumDays: Number(medium.trim()), busyVisits: Number(busyV.trim()), highVisits: Number(highV.trim()) };
  const problem = [high, medium, busyV, highV].some((x) => x.trim() === "") ? "Isi semua angka." : loadRuleError(next);
  const dirty = next.highDays !== rule.highDays || next.mediumDays !== rule.mediumDays || next.busyVisits !== rule.busyVisits || next.highVisits !== rule.highVisits;

  async function send(body: unknown) {
    setBusy(true); setError("");
    const r = await callApi("PUT", "/api/v1/reports/load/rule", body);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast("Batas jeda disimpan.");
    onSaved();
    onClose();
  }

  return (
    <Modal title="Atur batas jeda" onClose={onClose} dirty={dirty && !busy}
      footer={<>
        <button type="button" className={`${btnGhost} mr-auto`} disabled={busy || rule.isDefault} onClick={() => void send({ reset: true })}>
          Kembalikan ke bawaan
        </button>
        <button type="button" className={btnPrimary} disabled={busy || !!problem || !dirty} onClick={() => void send(next)}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm font-medium leading-relaxed text-[var(--ink-2)]">
          Tingkat jeda dilihat dari jarak ke tugas ibadah sebelumnya: makin dekat, makin perlu jeda. Angka ini berlaku di halaman Ritme pelayanan, unduhan Excel, dan ikon info saat menyusun jadwal. Jadwal tidak berubah.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Perlu jeda (hari)" hint={`Sudah melayani dalam ... hari sebelumnya. ${LOAD_LIMITS.low}–${LOAD_LIMITS.high}. Bawaan ${DEFAULT_LOAD_RULE.highDays}.`}>
            <input value={high} onChange={(e) => setHigh(e.target.value)} inputMode="numeric" className={inputCls} autoFocus />
          </Field>
          <Field label="Jeda singkat (hari)" hint={`Harus lebih besar dari batas perlu jeda. Bawaan ${DEFAULT_LOAD_RULE.mediumDays}.`}>
            <input value={medium} onChange={(e) => setMedium(e.target.value)} inputMode="numeric" className={inputCls} />
          </Field>
        </div>
        <p className="m-0 text-sm font-medium leading-relaxed text-[var(--ink-2)]">
          Saat latihan ikut dihitung (pilihan Hitung di Ritme pelayanan), latihan tidak ikut aturan jarak di atas. Latihan dinilai dari berapa hari seseorang harus ke gereja, ibadah atau latihan, dalam {VISIT_WINDOW} hari berturut-turut. Ibadah dan latihan di hari yang sama dihitung satu kali datang.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Jeda singkat (hari ke gereja per ${VISIT_WINDOW} hari)`} hint={`Mulai dari berapa hari. 2–${VISIT_WINDOW}. Bawaan ${DEFAULT_LOAD_RULE.busyVisits}.`}>
            <input value={busyV} onChange={(e) => setBusyV(e.target.value)} inputMode="numeric" className={inputCls} />
          </Field>
          <Field label={`Perlu jeda (hari ke gereja per ${VISIT_WINDOW} hari)`} hint={`Harus lebih banyak dari jeda singkat. Bawaan ${DEFAULT_LOAD_RULE.highVisits}.`}>
            <input value={highV} onChange={(e) => setHighV(e.target.value)} inputMode="numeric" className={inputCls} />
          </Field>
        </div>
        {problem ? (
          <p role="alert" className="m-0 rounded-xl bg-[#FBEFD6] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{problem}</p>
        ) : (
          <div role="status" className="flex flex-col gap-1.5 text-sm font-semibold">
            <span className="rounded-xl px-3.5 py-2 leading-relaxed" style={{ background: LEVEL_STYLE.TINGGI.bg, color: LEVEL_STYLE.TINGGI.fg }}>Tinggi: sudah melayani dalam {next.highDays} hari sebelumnya.</span>
            <span className="rounded-xl px-3.5 py-2 leading-relaxed" style={{ background: LEVEL_STYLE.SEDANG.bg, color: LEVEL_STYLE.SEDANG.fg }}>Sedang: sudah melayani dalam {next.highDays + 1}–{next.mediumDays} hari sebelumnya.</span>
            <span className="px-1 text-xs font-medium text-[var(--ink-2)]">Rumusnya: {loadRuleText(next)}. Dengan latihan: {visitRuleText(next)}.</span>
          </div>
        )}
        {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-3.5 py-2.5 text-sm font-semibold text-[#9b1c1c]">{error}</p>}
      </div>
    </Modal>
  );
}
