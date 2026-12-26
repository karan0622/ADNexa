import fs from 'node:fs';
import { db, initDatabase } from '../server/db.js';
import { restoreBackup } from '../server/backup.js';

const [, , file, confirm] = process.argv;
if (!file || confirm !== '--replace-everything') {
  console.error('Usage: npm run db:restore -- <backup.json> --replace-everything');
  process.exit(1);
}
await initDatabase();
console.log('Restored:', await restoreBackup(JSON.parse(fs.readFileSync(file, 'utf8'))));
await db.close();
