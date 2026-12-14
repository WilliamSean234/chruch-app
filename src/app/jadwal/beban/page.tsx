import { redirect } from "next/navigation";

/** Alamat lama (sebelum diganti nama jadi Ritme pelayanan); tetap diteruskan supaya tautan tersimpan tidak mati. */
export default function BebanPage() {
  redirect("/jadwal/ritme");
}
