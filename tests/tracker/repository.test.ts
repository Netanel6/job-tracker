import { beforeEach, describe, it, expect, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';
import { createBoardRepository } from '@/feature/tracker/data/firebase-repositories';
const { listeners, stops, run } = vi.hoisted(() => ({
  listeners: [] as {
    next: (value: unknown) => void;
    fail: (error: unknown) => void;
  }[],
  stops: [] as ReturnType<typeof vi.fn>[],
  run: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: (...args: unknown[]) => args.join('/'),
  collection: (...args: unknown[]) => args.join('/'),
  onSnapshot: (
    _ref: unknown,
    _options: unknown,
    next: (value: unknown) => void,
    fail: (error: unknown) => void,
  ) => {
    listeners.push({ next, fail });
    const stop = vi.fn();
    stops.push(stop);
    return stop;
  },
  query: (ref: unknown) => ref,
  orderBy: vi.fn(),
  limit: vi.fn(),
  runTransaction: run,
}));
beforeEach(() => {
  listeners.length = 0;
  stops.length = 0;
  run.mockReset();
});
describe('Firestore repository', () => {
  it('does not resurrect stale data after a terminal stream failure', () => {
    const next = vi.fn();
    const stop = createBoardRepository({} as Firestore).subscribe(next);
    listeners[0]!.next({
      exists: () => true,
      data: () => ({
        schemaVersion: 2,
        ownerEmail: 'owner@example.test',
      }),
      metadata: { fromCache: false, hasPendingWrites: false },
    });
    const empty = {
      docs: [],
      metadata: { fromCache: false, hasPendingWrites: false },
    };
    for (const listener of listeners.slice(1)) listener.next(empty);
    expect(next.mock.lastCall?.[0].ok).toBe(true);
    listeners[1]!.fail({ code: 'permission-denied' });
    expect(next.mock.lastCall?.[0].ok).toBe(true);
    listeners[2]!.fail({ code: 'permission-denied' });
    expect(next.mock.lastCall?.[0].ok).toBe(false);
    const count = next.mock.calls.length;
    listeners[2]!.next(empty);
    expect(next).toHaveBeenCalledTimes(count);
    expect(stops.every((stop) => stop.mock.calls.length === 1)).toBe(true);
    stop();
  });
  it('rejects a concurrent change before writing', async () => {
    const set = vi.fn();
    run.mockImplementation(async (_db, body) =>
      body({
        get: async () => ({
          exists: () => true,
          data: () => ({ state: 'confirmed' }),
        }),
        set,
        delete: vi.fn(),
      }),
    );
    const result = await createBoardRepository({} as Firestore).change(
      {
        key: 'opening',
        before: { state: 'submitted' },
        after: { state: 'confirmed' },
      },
      new AbortController().signal,
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(set).not.toHaveBeenCalled();
  });
  it('does not write an already aborted operation', async () => {
    const set = vi.fn();
    run.mockImplementation(async (_db, body) => body({ get: vi.fn(), set }));
    const signal = AbortSignal.abort();
    await createBoardRepository({} as Firestore).change(
      { key: 'opening', before: null, after: { state: 'submitted' } },
      signal,
    );
    expect(set).not.toHaveBeenCalled();
  });
});
