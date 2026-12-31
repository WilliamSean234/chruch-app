/** Jenis notifikasi dan untuk siapa. Aman dipakai di sisi browser (tanpa impor server). */
export type Audience = "SEMUA" | "PELAYAN" | "PENJADWAL" | "PENGELOLA" | "SUPERADMIN" | "AKUN" | "KELOMPOK" | "ABSEN" | "RUANGAN" | "JEMAAT" | "PENGURUS";

export const NOTIF_KINDS = [
  { kind: "ULANG_TAHUN", audience: "SEMUA", label: "Ulang tahun jemaat", hint: "Pagi hari ketika ada jemaat yang berulang tahun. Satu pesan gabungan bila lebih dari satu orang; ulang tahun Anda sendiri tidak diberitahukan ke Anda." },
  { kind: "RENUNGAN", audience: "SEMUA", label: "Renungan baru", hint: "Saat renungan yang dijadwalkan Penulis Renungan tayang (judul, lalu ayat dan rujukannya). Ketuk untuk membaca lengkap dan menandai sudah dibaca." },
  { kind: "PELAYAN_DIBERITAHU", audience: "PELAYAN", label: "Pemberitahuan jadwal dari Penjadwal", hint: "Saat Penjadwal menekan tombol beri tahu pelayan pada acara yang sudah terbit." },
  { kind: "LAGU_DIBAGIKAN", audience: "PELAYAN", label: "Daftar lagu ibadah", hint: "Saat PIC atau Penjadwal membagikan atau memperbarui daftar lagu, alur, dan chord ibadah tempat Anda bertugas. Pemberi tahu memilih sendiri siapa yang dikabari." },
  { kind: "LAGU_DITINJAU", audience: "PELAYAN", label: "Usulan lagu disetujui atau dikembalikan", hint: "Untuk Liturgos/WL: saat Penjadwal menyetujui usulan lagu Anda (daftar langsung terbit), atau mengembalikannya dengan catatan." },
  { kind: "LAGU_PENGINGAT", audience: "PELAYAN", label: "Pengingat mengajukan lagu", hint: "Untuk Liturgos/WL yang bertugas di sebuah ibadah tetapi belum mengajukan lagunya. Sekali per ibadah, pada jarak hari sebelum acara yang diatur Penjadwal." },
  { kind: "LAGU_DIAJUKAN", audience: "PENJADWAL", label: "Usulan lagu menunggu persetujuan", hint: "Saat Liturgos/WL mengajukan daftar lagu sebuah ibadah. Satu pesan per pengajuan." },
  { kind: "LATIHAN_CATATAN", audience: "PELAYAN", label: "Catatan hasil latihan", hint: "Saat Penjadwal atau PIC tim menuliskan catatan hasil latihan yang Anda ikuti (mis. bagian yang perlu dilatih lagi). Hanya peserta latihan itu; penulisnya tidak diberi tahu. Satu pesan per catatan baru, bukan tiap kali disimpan ulang." },
  { kind: "PELAYAN_BATAL", audience: "PELAYAN", label: "Jadwal dibatalkan atau diganti", hint: "Saat acara terbit tempat Anda bertugas dibatalkan, atau tugas Anda dialihkan atau ditambahkan karena penggantian." },
  { kind: "PELAYAN_H1", audience: "PELAYAN", label: "Pengingat sehari sebelumnya", hint: "Satu pesan gabungan sore sebelum acara atau latihan. Tidak ada pengingat di hari tanpa jadwal." },
  { kind: "PELAYAN_ALERT", audience: "PELAYAN", label: "Alert tugas yang Anda atur sendiri", hint: "Pesan tepat waktu sesuai alert yang Anda pasang di rincian jadwal (mis. 30 menit sebelum acara). Batal sendiri bila Anda tidak lagi bertugas di acara itu." },
  { kind: "PELAYAN_BULANAN", audience: "PELAYAN", label: "Ringkasan jadwal tiap awal bulan", hint: "Tanggal 1: semua acara, posisi, latihan, dan rapat Anda bulan itu. Tidak dikirim bila tidak ada." },
  { kind: "PENJADWAL_KEHADIRAN", audience: "PENJADWAL", label: "Kehadiran belum diisi", hint: "Sekali setelah acara selesai, dan sekali lagi paling lama 3 hari kemudian." },
  { kind: "KEHADIRAN_JAM", audience: "PENJADWAL", label: "Pengingat isi kehadiran hari ini", hint: "Pada hari dan jam yang diatur Superadmin, hanya bila ibadah hari itu belum diisi kehadirannya. Tidak ada pesan bila sudah terisi." },
  { kind: "PENJADWAL_ATURAN", audience: "PENJADWAL", label: "Pelanggaran aturan baru", hint: "Hanya bila ada pelanggaran baru, maksimal sekali sehari." },
  { kind: "ONLINE_H1", audience: "SEMUA", label: "Pengingat ibadah online", hint: "Sore sebelum ibadah online yang tautannya untuk Anda (semua orang atau komunitas Anda). Penjadwal bisa mematikannya per acara. Tidak berisi tautan; buka di aplikasi." },
  { kind: "TUKAR_MASUK", audience: "PENGELOLA", label: "Permintaan pengganti baru", hint: "Saat seorang pelayan meminta kursinya digantikan di tim Anda. Satu pesan per permintaan." },
  { kind: "TUKAR_DITOLAK", audience: "PELAYAN", label: "Permintaan pengganti ditolak", hint: "Saat permintaan pengganti Anda ditolak. Bila disetujui, Anda menerima pemberitahuan jadwal diganti seperti biasa." },
  { kind: "ORANG_BARU_DIPUTUSKAN", audience: "PENGELOLA", label: "Pengajuan orang baru disetujui atau ditolak", hint: "Saat Admin Jemaat atau Superadmin memutuskan pengajuan orang baru dari unggahan jadwal tim. Memuat siapa yang mengajukan dan tanggalnya." },
  { kind: "ORANG_BARU_DIAJUKAN", audience: "JEMAAT", label: "Pengajuan orang baru dari jadwal", hint: "Saat Penjadwal mengajukan nama yang belum ada di data jemaat dari unggahan jadwal tim, lengkap dengan pelayanannya. Satu pesan per orang." },
  { kind: "CADANGAN_BULANAN", audience: "SUPERADMIN", label: "Pengingat unduh cadangan", hint: "Tanggal 1 tiap bulan: ingatkan mengunduh cadangan data ke Excel. Tidak dikirim bila Anda sudah mengunduh dalam 25 hari terakhir." },
  { kind: "PENDAFTARAN_BARU", audience: "AKUN", label: "Permintaan akun baru", hint: "Saat seseorang mengajukan akun lewat halaman Daftar dan menunggu persetujuan. Satu pesan per permintaan." },
  { kind: "ABSEN_BELUM", audience: "ABSEN", label: "Kehadiran acara Anda belum diisi", hint: "Sekali setelah acara tempat Anda ditugaskan selesai, dan sekali lagi paling lama 3 hari kemudian bila masih kosong." },
  { kind: "RUANGAN_H1", audience: "RUANGAN", label: "Pengingat peminjaman ruangan", hint: "Sore sebelum hari ada peminjaman ruangan. Satu pesan gabungan; tidak ada pesan bila besok tidak ada peminjaman." },
  { kind: "RUANGAN_CATAT", audience: "RUANGAN", label: "Peminjaman dicatat, diubah, atau dibatalkan", hint: "Saat Admin Ruangan lain (atau Superadmin) mencatat, mengubah, atau membatalkan peminjaman, supaya Anda tidak menjawab dengan jadwal yang sudah berubah." },
  { kind: "ACARA_BELUM_TERBIT", audience: "PENGURUS", label: "Acara bulan ini belum diterbitkan", hint: "Pada tanggal dan jam yang Anda atur sendiri, bila acara kelompok Anda bulan ini masih draf. Tidak ada pesan bila semuanya sudah terbit." },
  { kind: "RAPAT_KABAR", audience: "KELOMPOK", label: "Rapat kelompok baru, berubah, atau dibatalkan", hint: "Saat rapat kelompok Anda dibuat, jamnya atau tempatnya berubah, atau dibatalkan. Hanya nama kelompok, hari, dan jam; isi rapat tidak ikut." },
  { kind: "KELOMPOK_H1", audience: "KELOMPOK", label: "Pengingat rapat kelompok", hint: "Sehari sebelum rapat atau acara kelompok Anda." },
] as const;

export type NotifKind = (typeof NOTIF_KINDS)[number]["kind"];
export const AUDIENCE_LABEL: Record<Audience, string> = { SEMUA: "Untuk semua", PELAYAN: "Sebagai pelayan", PENJADWAL: "Sebagai penjadwal", PENGELOLA: "Sebagai pengelola jadwal (Penjadwal dan Admin Tim)", SUPERADMIN: "Sebagai Superadmin", AKUN: "Sebagai pengelola permintaan daftar (Superadmin dan pemegang tab Permintaan daftar)", KELOMPOK: "Sebagai anggota kelompok", ABSEN: "Sebagai petugas absen", RUANGAN: "Sebagai pengelola ruangan (Admin Ruangan)", JEMAAT: "Sebagai pengelola data jemaat (Admin Jemaat dan Superadmin)", PENGURUS: "Sebagai pengurus acara kelompok" };

const KINDS = new Set<string>(NOTIF_KINDS.map((k) => k.kind));
export const isNotifKind = (v: string): v is NotifKind => KINDS.has(v);
export const kindsFor = (audiences: Audience[]) => NOTIF_KINDS.filter((k) => audiences.includes(k.audience));
