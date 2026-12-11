BEGIN;

CREATE TABLE "schools" (
    "id" TEXT NOT NULL,
    "subdomain" TEXT NOT NULL,
    CONSTRAINT "schools_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "schools_id_fkey" FOREIGN KEY ("id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "schools_subdomain_check" CHECK ("subdomain" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
);
CREATE UNIQUE INDEX "schools_subdomain_key" ON "schools"("subdomain");

-- Keep creating school identities when an older API revision still serves traffic.
-- The trigger blocks a concurrent organization insert until the backfill commits.
CREATE FUNCTION "create_school_identity"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO "schools" ("id", "subdomain") VALUES (NEW."id", NEW."slug");
    RETURN NEW;
END;
$$;

CREATE TRIGGER "organizations_create_school_identity"
AFTER INSERT ON "organizations"
FOR EACH ROW EXECUTE FUNCTION "create_school_identity"();

INSERT INTO "schools" ("id", "subdomain")
SELECT "id", "slug" FROM "organizations";

COMMIT;
