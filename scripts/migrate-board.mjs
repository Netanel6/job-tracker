import { mkdir, writeFile } from 'node:fs/promises';
import {
  adminClient,
  boardPath,
  database,
  fields,
  list,
  unpack,
} from './firebase-admin.mjs';
const request = await adminClient();
const board = await request(boardPath);
const source = unpack(board.fields);
if (process.argv.includes('--finalize')) {
  if (source.schemaVersion !== 2) throw Error('Migrate before finalizing');
  if (!source.payload) {
    console.log('Legacy payload already removed');
    process.exit(0);
  }
  await request(database + '/documents:commit', {
    method: 'POST',
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: boardPath,
            fields: fields({
              schemaVersion: 2,
              ownerEmail: source.ownerEmail,
              scannedAt: source.scannedAt,
            }),
          },
          currentDocument: { updateTime: board.updateTime },
        },
      ],
    }),
  });
  console.log('Removed legacy payload; metadata only');
  process.exit(0);
}
if (source.schemaVersion === 2) {
  console.log('Schema 2 already applied; no writes');
  process.exit(0);
}
const payload = JSON.parse(source.payload);
if (
  !Array.isArray(payload.openings) ||
  !Array.isArray(payload.careers?.records) ||
  !payload.cvFiles ||
  !payload.ownerEmail
)
  throw Error('Invalid legacy board');
const entries = [
  ...payload.openings.map((job) => ['openings', job.id, job]),
  ...payload.careers.records.map((row) => [
    'applications',
    row.id,
    {
      ...row,
      track: row.track || 'unknown',
      ...(row.links
        ? { links: row.links.map(([label, url]) => ({ label, url })) }
        : {}),
    },
  ]),
  ...Object.entries(payload.cvFiles).map(([id, cv]) => [
    'resumes',
    id,
    { file: cv.file, libraryId: cv.id },
  ]),
];
const paths = entries.map(([collection, id]) => collection + '/' + id);
if (
  new Set(paths).size !== paths.length ||
  entries.some(([, id]) => !/^[A-Za-z0-9_-]{1,80}$/.test(id))
)
  throw Error('Invalid/duplicate IDs');
if (entries.length > 490) throw Error('Migration exceeds one atomic batch');
console.log(
  JSON.stringify({
    openings: payload.openings.length,
    applications: payload.careers.records.length,
    resumes: Object.keys(payload.cvFiles).length,
    mode: process.argv.includes('--apply') ? 'apply' : 'dry-run',
  }),
);
if (!process.argv.includes('--apply')) process.exit(0);
const statuses = await list(request, boardPath + '/statuses');
await mkdir('.migration-backups', { recursive: true, mode: 0o700 });
const backup = '.migration-backups/board-' + Date.now() + '.json';
await writeFile(backup, JSON.stringify({ board, statuses }), {
  mode: 0o600,
  flag: 'wx',
});
const writes = entries.map(([collection, id, value]) => ({
  update: {
    name: boardPath + '/' + collection + '/' + id,
    fields: fields(value),
  },
  currentDocument: { exists: false },
}));
writes.push({
  update: {
    name: boardPath,
    fields: {
      ...board.fields,
      ...fields({
        schemaVersion: 2,
        ownerEmail: payload.ownerEmail,
        scannedAt: payload.careers.scannedAt,
      }),
    },
  },
  currentDocument: { updateTime: board.updateTime },
});
await request(database + '/documents:commit', {
  method: 'POST',
  body: JSON.stringify({ writes }),
});
for (const collection of ['openings', 'applications', 'resumes']) {
  const actual = await list(request, boardPath + '/' + collection);
  const expected = entries.filter(([name]) => name === collection);
  if (actual.length !== expected.length)
    throw Error('Count mismatch ' + collection);
  for (const [, id, value] of expected) {
    const doc = actual.find((d) => d.name.endsWith('/' + id));
    if (JSON.stringify(unpack(doc.fields)) !== JSON.stringify(value)) {
      const { isDeepStrictEqual } = await import('node:util');
      if (!isDeepStrictEqual(unpack(doc.fields), value))
        throw Error('Content mismatch ' + collection + '/' + id);
    }
  }
}
const after = await list(request, boardPath + '/statuses');
const { isDeepStrictEqual } = await import('node:util');
if (!isDeepStrictEqual(statuses, after))
  throw Error('Statuses changed during migration; inspect before proceeding');
console.log(
  'Verified all migrated fields and unchanged statuses. Backup: ' + backup,
);
