BEGIN;

ALTER TABLE "schools"
    ADD COLUMN "code" TEXT,
    ADD COLUMN "curricula" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "schools_code_key" ON "schools"("code");

CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "schoolId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_events_schoolId_createdAt_idx" ON "audit_events"("schoolId", "createdAt");

COMMIT;
