-- Add the demonstration roles without renaming the accepted Sprint 1 roles.
ALTER TYPE "UserRoleName" ADD VALUE IF NOT EXISTS 'DATA_MANAGER';
ALTER TYPE "UserRoleName" ADD VALUE IF NOT EXISTS 'AUDITOR';

-- Incrementing this value invalidates every previously issued JWT for a user.
ALTER TABLE "User"
ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
