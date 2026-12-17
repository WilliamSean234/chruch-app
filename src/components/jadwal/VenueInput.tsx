"use client";

import { useEffect, useState } from "react";
import { callApi, inputCls } from "./api";
import { VENUE_MAX } from "@/lib/venueRules";

/** Nama tempat untuk acara di luar gedung gereja, dengan saran dari tempat yang pernah dipakai. Muncul saat ruangan "Di luar gereja…" dipilih. */
export default function VenueInput({ value, onChange, disabled = false, className = "" }: { value: string; onChange: (v: string) => void; disabled?: boolean; className?: string }) {
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => { callApi("GET", "/api/v1/venues").then((r) => r.ok && setSaved(r.data.items as string[])); }, []);
  return (
    <label className={`flex flex-col gap-1.5 text-[13px] font-bold ${className}`}>Nama tempat
      <input className={inputCls} value={value} disabled={disabled} maxLength={VENUE_MAX} list="venue-saran" onChange={(e) => onChange(e.target.value)} placeholder="Mis. Gedung Graha Pena" />
      <datalist id="venue-saran">{saved.map((v) => <option key={v} value={v} />)}</datalist>
      <span className="text-xs font-medium text-[var(--ink-2)]">Di luar gedung gereja: tidak memakai ruangan dan tidak dicek bentrok ruangan.</span>
    </label>
  );
}
