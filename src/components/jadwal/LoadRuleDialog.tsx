"use client";

import { useState } from "react";
import Modal, { Field } from "@/components/master/Modal";
import { showToast } from "@/components/ui/Toast";
import { btnGhost, btnPrimary, callApi, errMsg, inputCls } from "./api";
import { DEFAULT_LOAD_RULE, LOAD_LIMITS, loadRuleError, loadRuleText, type LoadRuleInfo } from "@/lib/loadStats";
import { LEVEL_STYLE } from "./LoadHint";

/** Dialog "Atur batas jeda": dua angka hari yang menentukan tingkat perlu jeda dan jeda singkat. */
export default function LoadRuleDialog({ rule, onClose, onSaved }: { rule: LoadRuleInfo; onClose: () => void; onSaved: () => void }) {
  const [high, setHigh] = useState(String(rule.highDays));
  const [medium, setMedium] = useState(String(rule.mediumDays));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const next = { highDays: Number(high.trim()), mediumDays: Number(medium.trim()) };
  const problem = high.trim() === "" || medium.trim() === "" ? "Isi kedua angka." : loadRuleError(next);
  const dirty = next.highDays !== rule.highDays || next.mediumDays !== rule.mediumDays;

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
          Tingkat jeda dilihat dari jarak ke tugas sebelumnya: makin dekat, makin perlu jeda. Angka ini berlaku di halaman Ritme pelayanan, unduhan Excel, dan ikon info saat menyusun jadwal. Jadwal tidak berubah.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Perlu jeda (hari)" hint={`Sudah melayani dalam ... hari sebelumnya. ${LOAD_LIMITS.low}–${LOAD_LIMITS.high}. Bawaan ${DEFAULT_LOAD_RULE.highDays}.`}>
            <input value={high} onChange={(e) => setHigh(e.target.value)} inputMode="numeric" className={inputCls} autoFocus />
          </Field>
          <Field label="Jeda singkat (hari)" hint={`Harus lebih besar dari batas perlu jeda. Bawaan ${DEFAULT_LOAD_RULE.mediumDays}.`}>
            <input value={medium} onChange={(e) => setMedium(e.target.value)} inputMode="numeric" className={inputCls} />
          </Field>
        </div>
        {problem ? (
          <p role="alert" className="m-0 rounded-xl bg-[#FBEFD6] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{problem}</p>
        ) : (
          <div role="status" className="flex flex-col gap-1.5 text-sm font-semibold">
            <span className="rounded-xl px-3.5 py-2 leading-relaxed" style={{ background: LEVEL_STYLE.TINGGI.bg, color: LEVEL_STYLE.TINGGI.fg }}>Tinggi: sudah melayani dalam {next.highDays} hari sebelumnya.</span>
            <span className="rounded-xl px-3.5 py-2 leading-relaxed" style={{ background: LEVEL_STYLE.SEDANG.bg, color: LEVEL_STYLE.SEDANG.fg }}>Sedang: sudah melayani dalam {next.highDays + 1}–{next.mediumDays} hari sebelumnya.</span>
            <span className="px-1 text-xs font-medium text-[var(--ink-2)]">Rumusnya: {loadRuleText(next)}.</span>
          </div>
        )}
        {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-3.5 py-2.5 text-sm font-semibold text-[#9b1c1c]">{error}</p>}
      </div>
    </Modal>
  );
}
