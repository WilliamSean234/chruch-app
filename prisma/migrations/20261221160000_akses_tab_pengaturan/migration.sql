-- Akses tab Pengaturan per role (diatur Superadmin utama): tab dan sheet impor yang boleh dipakai.
ALTER TABLE "Role" ADD COLUMN "settingsAccess" JSONB;
