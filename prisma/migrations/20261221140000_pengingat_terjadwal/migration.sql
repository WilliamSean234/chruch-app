-- Pengingat terjadwal: isi kehadiran pada jam tetap (diatur Superadmin) dan acara belum terbit (diatur anggota kelompok pengurus acara).
ALTER TABLE "Tenant" ADD COLUMN "attendanceNudgeOn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN "attendanceNudgeDay" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Tenant" ADD COLUMN "attendanceNudgeTime" TEXT NOT NULL DEFAULT '12:30';
ALTER TABLE "User" ADD COLUMN "draftNudgeOn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "draftNudgeDay" INTEGER NOT NULL DEFAULT 20;
ALTER TABLE "User" ADD COLUMN "draftNudgeTime" TEXT NOT NULL DEFAULT '09:00';
