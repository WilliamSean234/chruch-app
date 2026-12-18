-- Kelompok rapat bisa dihubungkan ke posisi gereja (mis. Pengurus Pemuda + Pembina Pemuda): pemegang posisi otomatis jadi anggota, dan sebaliknya.
ALTER TABLE "MeetingGroup" ADD COLUMN "autoPositionIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
