import { describe, expect, it } from 'vitest';
import { decodeJobScanReport } from '@/feature/tracker/data/board-decoder';

describe('job scan reports', () => {
  const value = {
    jobsScanAt: '2026-12-20T10:15:00.000Z',
    jobsAdded: 0,
    feedsChecked: 2,
    feedsTotal: 3,
    errors: 1,
    uncovered: 2,
  };
  it('preserves a zero-result report and incomplete coverage', () => {
    expect(decodeJobScanReport(value)).toEqual({
      jobsScanAt: value.jobsScanAt,
      jobsAdded: 0,
      jobScanCoverage: { checked: 2, total: 3, errors: 1, uncovered: 2 },
    });
  });
  it('ignores absent or invalid reports without breaking the board', () => {
    expect(decodeJobScanReport(undefined)).toBeUndefined();
    expect(decodeJobScanReport({ ...value, feedsChecked: 4 })).toBeUndefined();
    expect(decodeJobScanReport({ ...value, jobsAdded: -1 })).toBeUndefined();
  });
});
