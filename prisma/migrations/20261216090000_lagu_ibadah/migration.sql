-- CreateTable
CREATE TABLE "EventSetlist" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "folderUrl" TEXT,
    "sharedAt" TIMESTAMPTZ(3),
    "sharedById" TEXT,
    "notifiedAt" TIMESTAMPTZ(3),
    "notifiedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedById" TEXT,
    "editedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventSetlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventSong" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "setlistId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "artist" TEXT,
    "youtubeUrl" TEXT,
    "arrangement" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "medley" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,

    CONSTRAINT "EventSong_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventSongChord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "instrument" TEXT NOT NULL,
    "driveFileId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventSongChord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventSetlist_eventId_key" ON "EventSetlist"("eventId");

-- CreateIndex
CREATE INDEX "EventSetlist_tenantId_idx" ON "EventSetlist"("tenantId");

-- CreateIndex
CREATE INDEX "EventSong_setlistId_position_idx" ON "EventSong"("setlistId", "position");

-- CreateIndex
CREATE INDEX "EventSongChord_songId_idx" ON "EventSongChord"("songId");

-- AddForeignKey
ALTER TABLE "EventSetlist" ADD CONSTRAINT "EventSetlist_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSong" ADD CONSTRAINT "EventSong_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "EventSetlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSongChord" ADD CONSTRAINT "EventSongChord_songId_fkey" FOREIGN KEY ("songId") REFERENCES "EventSong"("id") ON DELETE CASCADE ON UPDATE CASCADE;
