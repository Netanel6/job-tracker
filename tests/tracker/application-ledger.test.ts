import { expect, it } from 'vitest';
import {
  applicationLedger,
  ledgerState,
} from '@/feature/tracker/domain/ApplicationLedger';
import { board } from './fixtures';

const job = board.openings[0]!;
const historical = board.applications[0]!;
const history = (id: string) => ({
  ...historical,
  id,
  company: job.company,
  role: job.role,
  status: 'applied' as const,
  links: [['Vacancy', job.url]] as const,
});

it('merges the same ID and advances to receipt without losing history details', () => {
  const row = history(job.id);
  const result = applicationLedger({
    ...board,
    applications: [row],
    statuses: { opening: { state: 'confirmed', resume: 'sent.pdf' } },
  });
  expect(result.entries).toHaveLength(1);
  expect(result.entries[0]).toMatchObject({
    row,
    status: { state: 'receipt', resume: 'sent.pdf' },
    recordKey: 'history:opening',
  });
  expect(result.byOpening.get(job.id)).toBe(result.entries[0]);
});

it('matches a unique shared listing across IDs, preserving an advanced status and explicit resume', () => {
  const row = {
    ...history('other-id'),
    status: 'interview' as const,
    resume: 'original.pdf',
  };
  const input = {
    ...board,
    applications: [row],
    statuses: { opening: { state: 'confirmed' as const } },
  };
  const merged = applicationLedger(input);
  expect(merged.entries).toHaveLength(1);
  expect(merged.entries[0]?.status).toEqual({
    state: 'interview',
    resume: 'original.pdf',
  });
  expect(
    applicationLedger({
      ...input,
      statuses: {
        ...input.statuses,
        'history:other-id': { state: 'rejected', resume: '' },
      },
    }).entries[0]?.status,
  ).toEqual({ state: 'rejected', resume: '' });
});

it('never guesses based only on employer and role, or on an ambiguous shared link', () => {
  const row = history('different-id');
  const input = {
    ...board,
    statuses: { opening: { state: 'submitted' as const } },
  };
  expect(
    applicationLedger({ ...input, applications: [{ ...row, links: [] }] })
      .entries,
  ).toHaveLength(2);
  expect(
    applicationLedger({
      ...input,
      applications: [row, history('another-id')],
    }).entries,
  ).toHaveLength(3);
  expect(
    applicationLedger({
      ...input,
      openings: [job, { ...job, id: 'another-opening' }],
      applications: [row],
    }).entries,
  ).toHaveLength(2);
});

it('reflects the opening history overlay, without mistaking availability or the listing date for submission', () => {
  const rows = applicationLedger({
    ...board,
    openings: [{ ...job, addedAt: '2026-12-05T09:00:00Z' }],
    applications: [],
    statuses: {
      opening: { state: 'confirmed' },
      'history:opening': { state: 'rejected' },
      'availability:opening': { state: 'closed' },
    },
  });
  expect(rows.entries).toHaveLength(1);
  const [entry] = rows.entries;
  expect(entry?.row.date).toBeNull();
  expect(entry?.availabilityKey).toBe('availability:opening');
  expect(entry && ledgerState(entry.status)).toBe('rejected');
});
