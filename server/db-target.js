import { fileURLToPath } from 'node:url';

// Used by both the game and the read-only course demo. No connection or migration here.
const DEFAULT_FILE = fileURLToPath(new URL('../data/burgeria.db', import.meta.url));

export function pickTarget() {
  const url = process.env.DATABASE_URL || process.env.BURGERIA_DB_URL || '';
  if (/^postgres(ql)?:\/\//i.test(url)) return { kind: 'postgres', url };
  if (/^mysql:\/\//i.test(url)) return { kind: 'mysql', url };
  const file = process.env.BURGERIA_DB_PATH
    || (process.env.BURGERIA_DB && !process.env.BURGERIA_DB.includes('://')
      ? process.env.BURGERIA_DB
      : DEFAULT_FILE);
  return { kind: 'sqlite', path: file };
}
