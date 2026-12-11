-- CreateTable
CREATE TABLE "PersonRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rawName" TEXT NOT NULL,
    "rawKey" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "slots" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" TEXT,
    "rejectReason" TEXT,
    "personId" TEXT,
    "pendingKey" TEXT,

    CONSTRAINT "PersonRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PersonRequest_pendingKey_key" ON "PersonRequest"("pendingKey");

-- CreateIndex
CREATE INDEX "PersonRequest_tenantId_status_createdAt_idx" ON "PersonRequest"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PersonRequest_requestedById_status_idx" ON "PersonRequest"("requestedById", "status");
