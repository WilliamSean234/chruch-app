-- Template mingguan bisa melewati minggu tertentu dalam bulan (mis. Ibadah Remaja tidak diadakan minggu ke-1 karena digabung ibadah umum).
ALTER TABLE "EventTemplate" ADD COLUMN "skipOrdinals" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
