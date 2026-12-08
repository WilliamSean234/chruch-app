import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { createLoan, loanBody } from "@/lib/roomLoans";

/** Catat peminjaman ruangan. Hanya Admin Ruangan dan Superadmin (izin room.loan, diperiksa di createLoan). */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await createLoan(u, loanBody.parse(await req.json())), { status: 201 });
});
