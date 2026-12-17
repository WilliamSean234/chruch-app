import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { chordPdf } from "@/lib/setlist";

type Ctx = { params: Promise<{ id: string; chordId: string }> };

/** PDF chord untuk pelayan acara itu. Tautan Google Drive tidak pernah dikirim ke peramban; server yang mengambilnya. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id, chordId } = await params;
  const f = await chordPdf(u, id, chordId);
  return new Response(f.bytes as unknown as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${f.filename}"`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
});
