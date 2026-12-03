import { it, expect } from 'vitest';
import { applicationStatus } from '@/feature/tracker/domain/Board';
import { board } from './fixtures';
it('preserves baseline resume unless explicitly cleared or unsubmitted', () => {
  const row = { ...board.applications[0]!, resume: 'known.pdf' };
  expect(
    applicationStatus(row, { 'history:application': { state: 'interview' } })
      .resume,
  ).toBe('known.pdf');
  expect(
    applicationStatus(row, {
      'history:application': { state: 'interview', resume: '' },
    }).resume,
  ).toBe('');
  expect(
    applicationStatus(row, { 'history:application': { state: 'unsubmitted' } })
      .resume,
  ).toBeUndefined();
});
