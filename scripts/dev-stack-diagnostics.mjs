const DATABASE_CREDENTIAL_PATTERNS = [
  /\bP1000\b/i,
  /password authentication failed/i,
];

export function isDatabaseCredentialMismatch(logText) {
  const text = typeof logText === 'string' ? logText : '';
  return DATABASE_CREDENTIAL_PATTERNS.some((pattern) => pattern.test(text));
}

function safeVolumeName(volumeName) {
  const value = typeof volumeName === 'string' ? volumeName.trim() : '';
  return /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value) ? value : '';
}

export function databaseCredentialMismatchMessage(volumeName) {
  const safeName = safeVolumeName(volumeName);
  const removalCommand = safeName
    ? `docker volume rm "${safeName}"`
    : 'docker volume ls  # identify the ZERO2 PostgreSQL volume before removing anything';

  return `Database credential mismatch detected.
The existing PostgreSQL volume was initialized with a different password. Changing
POSTGRES_PASSWORD in .env does not change the password stored inside an existing database.

To preserve the database, restore the previous .env (or its matching database password),
then run: npm run dev:up -- --skip-build

Only if this is disposable local test data, stop the stack and manually recreate the volume:
  npm run dev:down
  ${removalCommand}
  npm run dev:up -- --skip-build

WARNING: removing that volume permanently deletes its local database. This helper never
removes Docker volumes automatically.`;
}
