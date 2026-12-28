"use client";

import { AddLink } from "@/components/ui/Actions";
import Fab from "@/components/ui/Fab";
import { useCalendarDay } from "@/lib/calendarDay";
import { ymd } from "@/lib/ui";

/** Tombol "Buat jadwal" di Kalender: bila di HP ada tanggal terpilih selain hari ini, formulirnya langsung memakai tanggal itu. */
export default function CalendarAdd() {
  const day = useCalendarDay();
  const href = day && day !== ymd(new Date()) ? `/jadwal/baru?tanggal=${day}` : "/jadwal/baru";
  return (
    <>
      <AddLink href="/jadwal/baru" label="Buat jadwal" className="max-md:hidden" />
      <Fab actions={[{ key: "new", label: "Buat jadwal", icon: "plus", href }]} />
    </>
  );
}
