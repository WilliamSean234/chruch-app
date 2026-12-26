-- Jabatan kelompok yang menjadi Admin Tim sebuah tim (USHER, PIMPINAN = Penatalayan/PAW, EBM). Kosong = jabatan biasa.
ALTER TABLE "GroupPosition" ADD COLUMN "adminTeam" TEXT;
