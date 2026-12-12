BEGIN;

CREATE TABLE "principal_invitations" (
    "schoolId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "delivery" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "principal_invitations_pkey" PRIMARY KEY ("schoolId"),
    CONSTRAINT "principal_invitations_schoolId_fkey"
        FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "principal_invitations_tokenHash_key" ON "principal_invitations"("tokenHash");

COMMIT;
