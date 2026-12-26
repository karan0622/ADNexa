import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Gives a test run its own empty database. It never uses DATABASE_URL, so tests can't touch
 * live records; set ADNEXA_TEST_DATABASE_URL to run against an empty Postgres server instead.
 */
export function isolateDatabase(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `adnexa-${name}-`));
  delete process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;
  if (process.env.ADNEXA_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.ADNEXA_TEST_DATABASE_URL;
  process.env.ADNEXA_DATA_DIR = path.join(dir, 'db');
  return dir;
}
