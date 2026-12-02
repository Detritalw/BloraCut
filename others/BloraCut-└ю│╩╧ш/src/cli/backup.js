#!/usr/bin/env node
import path from 'node:path';
import { createBackup, verifyBackup, previewBackup, BackupError } from '../core/backup.js';

const [command, argument, extra] = process.argv.slice(2);

function usage() {
  const lines = [
    'BloraCut local backup tool (no restore support)',
    '',
    'Usage:',
    '  node src/cli/backup.js create <new-destination-directory>',
    '  node src/cli/backup.js verify <existing-bundle-directory>',
    '  node src/cli/backup.js preview <existing-bundle-directory>',
    '',
    'Environment:',
    '  BLORACUT_DATA_FILE   project store JSON (default ./data/projects.json)',
    '  BLORACUT_MEDIA_DIR   managed asset directory (default ./data/media)',
    '  BLORACUT_RENDER_DIR  render output root, excluded from backups (default ./data/renders)',
    '',
    'Backup limit defaults: 5000 members, 2 GiB per media file, 32 MiB project store, 4 GiB total, 1 MiB manifest.',
    'Stop BloraCut before backup. This tool verifies backups but does not restore or overwrite live data.',
    '',
  ];
  process.stdout.write(lines.join('\n'));
}

if (!command || command === '--help' || command === '-h') usage();
else if (extra !== undefined || !argument) {
  process.stderr.write('Expected exactly one path argument. Use --help.\n');
  process.exitCode = 2;
} else {
  try {
    const result = command === 'create'
      ? await createBackup({ destination: path.resolve(argument) })
      : command === 'verify'
        ? await verifyBackup({ bundlePath: path.resolve(argument) })
        : command === 'preview'
          ? await previewBackup({ bundlePath: path.resolve(argument) })
          : null;
    if (!result) {
      process.stderr.write('Unknown command. Use --help.\n');
      process.exitCode = 2;
    } else {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      if (['verify', 'preview'].includes(command) && !result.ok) process.exitCode = 1;
    }
  } catch (error) {
    const record = { error: error instanceof BackupError ? error.code : 'BACKUP_FAILED', message: error.message, ...(error.details ? { details: error.details } : {}) };
    process.stderr.write(`${JSON.stringify(record)}\n`);
    process.exitCode = 1;
  }
}
