"use client";

import { useState } from "react";
import Modal, { Field } from "@/components/master/Modal";
import { showToast } from "@/components/ui/Toast";
import { btnGhost, btnPrimary, callApi, errMsg, inputCls } from "./api";
import { DEFAULT_HEAVY_RULE, HEAVY_LIMITS, heavyRuleError, heavyRuleText, heavyThreshold, type HeavyRuleInfo } from "@/lib/loadStats";

const dec = (n: number) => String(n).replace(".", ",");
const num = (s: string) => Number(s.trim().replace(",", "."));

/** Dialog "Atur batas beban tinggi": dua angka yang menentukan siapa yang diberi lencana kuning di statistik beban pelayan. */
export default function HeavyRuleDialog({ rule, average, onClose, onSaved }: { rule: HeavyRuleInfo; average: number; onClose: () => void; onSaved: () => void }) {
  const [min, setMin] = useState(String(rule.min));
  const [factor, setFactor] = useState(dec(rule.factor));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const next = { min: num(min), factor: num(factor) };
  const problem = min.trim() === "" || factor.trim() === "" ? "Isi kedua angka." : heavyRuleError(next);
  const dirty = next.min !== rule.min || next.factor !== rule.factor;
  const atDefault = next.min === DEFAULT_HEAVY_RULE.min && next.factor === DEFAULT_HEAVY_RULE.factor;

  async function send(body: unknown) {
    setBusy(true); setError("");
    const r = await callApi("PUT", "/api/v1/reports/load/rule", body);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast("Batas beban tinggi disimpan.");
    onSaved();
    onClose();
  }

  return (
    <Modal title="Atur batas beban tinggi" onClose={onClose} dirty={dirty && !busy}
      footer={<>
        <button type="button" className={`${btnGhost} mr-auto`} disabled={busy || (atDefault && rule.isDefault)} onClick={() => { setMin(String(DEFAULT_HEAVY_RULE.min)); setFactor(dec(DEFAULT_HEAVY_RULE.factor)); setError(""); if (!rule.isDefault) void send({ reset: true }); }}>
          Kembalikan ke bawaan
        </button>
        <button type="button" className={btnPrimary} disabled={busy || !!problem || !dirty} onClick={() => void send(next)}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm font-medium leading-relaxed text-[var(--ink-2)]">
          Lencana kuning “beban tinggi” muncul pada orang yang memenuhi <b>kedua</b> syarat di bawah. Angka ini berlaku untuk semua orang yang membuka halaman ini dan unduhan Excel. Jadwal tidak berubah.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paling sedikit (ibadah)" hint={`Bilangan bulat ${HEAVY_LIMITS.minLow}–${HEAVY_LIMITS.minHigh}. Bawaan ${DEFAULT_HEAVY_RULE.min}.`}>
            <input value={min} onChange={(e) => setMin(e.target.value)} inputMode="numeric" className={inputCls} autoFocus />
          </Field>
          <Field label="Kelipatan rata-rata (kali)" hint={`${HEAVY_LIMITS.factorLow}–${HEAVY_LIMITS.factorHigh}, boleh satu desimal. Bawaan ${dec(DEFAULT_HEAVY_RULE.factor)}.`}>
            <input value={factor} onChange={(e) => setFactor(e.target.value)} inputMode="decimal" className={inputCls} />
          </Field>
        </div>
        {problem ? (
          <p role="alert" className="m-0 rounded-xl bg-[#FBEFD6] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{problem}</p>
        ) : (
          <p role="status" className="m-0 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-sm font-semibold leading-relaxed text-[var(--primary-ink)]">
            Beban tinggi = {heavyRuleText(next)}.
            {average > 0 && <> Dengan rata-rata periode yang sedang dilihat ({dec(average)} ibadah), lencananya muncul mulai sekitar {heavyThreshold(average, next)} ibadah.</>}
          </p>
        )}
        {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-3.5 py-2.5 text-sm font-semibold text-[#9b1c1c]">{error}</p>}
      </div>
    </Modal>
  );
}
