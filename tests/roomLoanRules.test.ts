import { test } from "node:test";
import assert from "node:assert/strict";
import { LOAN_LIMITS, loanLabel, loanTimeError, tidy } from "../src/lib/roomLoanRules";

test("jam peminjaman: selesai harus setelah mulai dan paling lama 12 jam", () => {
  assert.equal(loanTimeError("10:00", "12:00"), null);
  assert.equal(loanTimeError("08:00", "20:00"), null); // tepat 12 jam masih boleh
  assert.match(loanTimeError("10:00", "10:00")!, /setelah jam mulai/);
  assert.match(loanTimeError("12:00", "10:00")!, /setelah jam mulai/);
  assert.match(loanTimeError("07:00", "20:01")!, /12 jam/);
  assert.equal(LOAN_LIMITS.maxHours, 12);
});

test("tidy merapikan spasi; label menyebut acara dan kelompok", () => {
  assert.equal(tidy("  Rapat   panitia \n Natal "), "Rapat panitia Natal");
  assert.equal(loanLabel("Rapat panitia Natal", "Pemuda"), "Rapat panitia Natal (Pemuda)");
});
