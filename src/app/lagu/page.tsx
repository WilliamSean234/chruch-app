import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import LibraryPage from "@/components/songs/LibraryPage";
import { canOpenLibrary } from "@/lib/songLibrary";

export default async function LaguPage() {
  const u = await currentUser();
  if (!(await canOpenLibrary(u))) redirect("/");
  return (
    <AppShell active="lagu" title="Perpustakaan lagu" subtitle="Lagu, nada dasar, chord, dan seberapa sering dipakai">
      <LibraryPage />
    </AppShell>
  );
}
