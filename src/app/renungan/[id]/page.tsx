import { notFound } from "next/navigation";
import { currentUser } from "@/components/AppShell";
import DevotionReader from "@/components/devotions/DevotionReader";
import { getDevotion, nextUnread } from "@/lib/devotions";
import { can } from "@/lib/rbac";
import { ApiError } from "@/lib/errors";

/** Mode baca layar penuh (tanpa bilah aplikasi). Penulis juga bisa membuka draf dan renungan terjadwal di sini sebagai pratinjau. */
export default async function RenunganDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await params;
  const d = await getDevotion(u, id).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
  if (!d) notFound();
  const next = d.state === "LIVE" ? await nextUnread(u, id) : null;
  return <DevotionReader d={d} canWrite={can(u, "devotion.write")} next={next} />;
}
