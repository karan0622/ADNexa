import { initDatabase, getDbPath, db } from '../server/db.js';
import { createBackup, listBackups, verifyBackup, restoreBackupToPath } from '../server/backup.js';

initDatabase();

const [, , cmd = 'backup', arg = ''] = process.argv;

try {
  if (cmd === 'backup') {
    const meta = createBackup(arg || 'manual');
    console.log('Backup created & verified:', JSON.stringify(meta, null, 2));
  } else if (cmd === 'list') {
    console.log(JSON.stringify(listBackups(), null, 2));
  } else if (cmd === 'verify') {
    if (!arg) throw new Error('Usage: node --experimental-sqlite scripts/backup-db.mjs verify <filename>');
    console.log(JSON.stringify(verifyBackup(arg), null, 2));
  } else if (cmd === 'restore') {
    if (!arg) throw new Error('Usage: node --experimental-sqlite scripts/backup-db.mjs restore <filename>');
    db.close();
    const result = restoreBackupToPath(arg, getDbPath());
    console.log('Database restored & verified:', JSON.stringify(result, null, 2));
  } else {
    console.error('Unknown command. Use: backup | list | verify <file> | restore <file>');
    process.exit(1);
  }
} finally {
  try {
    db.close();
  } catch {}
}
