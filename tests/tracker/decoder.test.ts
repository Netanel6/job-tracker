import { describe, it, expect } from 'vitest';
import {
  decodeOpening,
  decodeApplication,
  decodeMetadata,
  decodeStatus,
} from '@/feature/tracker/data/board-decoder';
import { board } from './fixtures';
describe('Firestore boundary', () => {
  it('maps structured opening documents and rejects unsafe links', () => {
    expect(decodeOpening('opening', board.openings[0])).toEqual(
      board.openings[0],
    );
    expect(() =>
      decodeOpening('opening', {
        ...board.openings[0],
        url: 'javascript:alert(1)',
      }),
    ).toThrow();
  });
  it('rejects old payloads and invalid owner metadata', () => {
    expect(() => decodeMetadata({ payload: '<html/>' })).toThrow();
    expect(() =>
      decodeMetadata({ schemaVersion: 2, ownerEmail: 123 }),
    ).toThrow();
  });
  it('decodes application links as objects', () => {
    expect(
      decodeApplication('app', {
        ...board.applications[0],
        links: [{ label: 'Job', url: 'https://example.test' }],
      }).links,
    ).toEqual([['Job', 'https://example.test']]);
    expect(() =>
      decodeApplication('app', {
        ...board.applications[0],
        links: [{ label: 'Job', url: 'data:text/html,x' }],
      }),
    ).toThrow();
  });
  it('keeps closure separate from application progress', () => {
    expect(decodeStatus('availability:opening', { state: 'closed' })).toEqual({
      state: 'closed',
    });
    expect(() => decodeStatus('opening', { state: 'closed' })).toThrow();
    expect(() =>
      decodeStatus('availability:opening', { state: 'confirmed' }),
    ).toThrow();
  });
});
it('rejects array coercion at enum boundaries', () => {
  expect(() =>
    decodeOpening('opening', { ...board.openings[0], track: ['tech'] }),
  ).toThrow();
  expect(() => decodeStatus('opening', { state: ['submitted'] })).toThrow();
  expect(() => decodeStatus('history:row', { state: 'confirmed' })).toThrow();
});

it('accepts an optional date for new openings and rejects malformed timestamps', () => {
  const opening = board.openings[0]!;
  const addedAt = '2026-12-03T15:52:45Z';
  expect(decodeOpening('opening', { ...opening, addedAt }).addedAt).toBe(
    addedAt,
  );
  expect(() =>
    decodeOpening('opening', { ...opening, addedAt: 'invalid' }),
  ).toThrow();
});

it('loads jobs independently of obsolete or missing synchronization fields', () => {
  const root = { schemaVersion: 2, ownerEmail: 'x' };
  const expected = { ownerEmail: 'x' };
  expect(decodeMetadata(root)).toEqual(expected);
  expect(
    decodeMetadata({
      ...root,
      scannedAt: 'invalid',
      mailScanAt: '2026-12-04T20:00:00Z',
      mailSyncPending: 2,
      jobsScanAt: 'bad',
      jobsAdded: 4,
    }),
  ).toEqual(expected);
  const jobsScanAt = '2026-12-04T19:45:00Z';
  for (const jobsAdded of [0, 4]) {
    expect(decodeMetadata({ ...root, jobsScanAt, jobsAdded })).toEqual({
      ...expected,
      jobsScanAt,
      jobsAdded,
    });
  }
  expect(decodeMetadata({ ...root, jobsScanAt, jobsAdded: -1 })).toEqual({
    ...expected,
    jobsScanAt,
  });
});
