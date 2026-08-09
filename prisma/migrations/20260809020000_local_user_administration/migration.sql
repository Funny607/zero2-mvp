ALTER TABLE "User"
ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "passwordChangedAt" TIMESTAMP(3);

CREATE INDEX "User_role_isActive_idx" ON "User"("role", "isActive");

UPDATE "User"
SET "email" = lower(btrim("email")),
    "name" = btrim("name");

ALTER TABLE "User"
ADD CONSTRAINT "User_email_normalized_check" CHECK (
  length(btrim("email")) > 0 AND "email" = lower(btrim("email"))
),
ADD CONSTRAINT "User_name_not_blank_check" CHECK (length(btrim("name")) > 0),
ADD CONSTRAINT "User_password_hash_not_blank_check" CHECK (length("passwordHash") > 0),
ADD CONSTRAINT "User_token_version_nonnegative_check" CHECK ("tokenVersion" >= 0),
ADD CONSTRAINT "User_forced_change_timestamp_check" CHECK (
  "mustChangePassword" = false OR "passwordChangedAt" IS NOT NULL
);

CREATE UNIQUE INDEX "User_email_normalized_key"
ON "User"(lower(btrim("email")));
