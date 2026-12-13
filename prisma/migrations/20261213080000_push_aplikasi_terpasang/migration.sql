-- Langganan notifikasi dari aplikasi terpasang menggantikan langganan tab browser di HP yang sama (mencegah pesan dobel).
ALTER TABLE "PushSubscription" ADD COLUMN IF NOT EXISTS "standalone" BOOLEAN NOT NULL DEFAULT false;
