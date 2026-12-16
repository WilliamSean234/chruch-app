-- Perpustakaan lagu: lagu yang bisa dipakai ulang di banyak acara, chord per instrumen dan nada dasar
CREATE TABLE "LibrarySong" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "artist" TEXT,
    "youtubeUrl" TEXT,
    "defaultKey" TEXT,
    "arrangement" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedById" TEXT,
    "editedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LibrarySong_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LibraryChord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "instrument" TEXT NOT NULL,
    "songKey" TEXT,
    "driveFileId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LibraryChord_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "EventSong" ADD COLUMN "songKey" TEXT, ADD COLUMN "libraryId" TEXT;

CREATE UNIQUE INDEX "LibrarySong_tenantId_titleKey_key" ON "LibrarySong"("tenantId", "titleKey");
CREATE INDEX "LibraryChord_songId_idx" ON "LibraryChord"("songId");
CREATE INDEX "EventSong_libraryId_idx" ON "EventSong"("libraryId");

ALTER TABLE "LibraryChord" ADD CONSTRAINT "LibraryChord_songId_fkey" FOREIGN KEY ("songId") REFERENCES "LibrarySong"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSong" ADD CONSTRAINT "EventSong_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "LibrarySong"("id") ON DELETE SET NULL ON UPDATE CASCADE;
