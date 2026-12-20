import { StrictMode } from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TrackerScreen } from '@/feature/tracker/presentation/TrackerScreen';
import { useBoardController } from '@/feature/tracker/presentation/useBoardController';
import type { TrackerServices } from '@/feature/tracker/domain/BoardRepository';
import type { AppResult } from '@/core/result/AppResult';
import type { Board } from '@/feature/tracker/domain/Board';
import { board } from './fixtures';
function fixture() {
  const sessions: ((value: boolean) => void)[] = [];
  const boards: ((value: AppResult<Board>) => void)[] = [];
  const stopSession = vi.fn();
  const stopBoard = vi.fn();
  const services: TrackerServices = {
    session: {
      observe(next) {
        sessions.push(next);
        return stopSession;
      },
      signIn: async () => ({ ok: true, value: undefined }),
      signOut: async () => ({ ok: true, value: undefined }),
    },
    board: {
      subscribe(next) {
        boards.push(next);
        return stopBoard;
      },
      change: vi.fn(async (): Promise<AppResult<void>> => ({
        ok: true,
        value: undefined,
      })),
    },
  };
  return { services, sessions, boards, stopSession, stopBoard };
}
describe('screen ownership', () => {
  it('cleans Strict Mode subscriptions and ignores stale board results after sign out', async () => {
    const f = fixture();
    const { result, unmount } = renderHook(
      () => useBoardController(f.services, vi.fn()),
      { wrapper: StrictMode },
    );
    expect(f.stopSession).toHaveBeenCalledTimes(1);
    act(() => f.sessions.at(-1)!(true));
    act(() => f.boards.at(-1)!({ ok: true, value: board }));
    expect(result.current.state.phase).toBe('ready');
    const stale = f.boards.at(-1)!;
    act(() => f.sessions.at(-1)!(false));
    act(() => stale({ ok: true, value: board }));
    expect(result.current.state.board).toBeNull();
    expect(result.current.state.phase).toBe('signedOut');
    unmount();
    expect(f.stopBoard).toHaveBeenCalled();
  });
  it('serializes writes and emits effects only to the current route callback', async () => {
    const f = fixture();
    let finish!: (value: AppResult<void>) => void;
    f.services.board.change = vi.fn(
      () =>
        new Promise<AppResult<void>>((resolve) => {
          finish = resolve;
        }),
    );
    const old = vi.fn(),
      current = vi.fn();
    const { result, rerender } = renderHook(
      ({ effect }) => useBoardController(f.services, effect),
      { initialProps: { effect: old } },
    );
    act(() => f.sessions[0]!(true));
    act(() => f.boards[0]!({ ok: true, value: board }));
    const change = {
      key: 'availability:opening',
      before: null,
      after: { state: 'closed' as const },
    };
    act(() => {
      void result.current.change(change);
      void result.current.change(change);
    });
    expect(f.services.board.change).toHaveBeenCalledTimes(1);
    rerender({ effect: current });
    await act(async () => finish({ ok: true, value: undefined }));
    expect(old).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledTimes(1);
    expect(result.current.state.undo).toEqual(change);
  });
  it('ignores a write completion after sign out even when the repository ignores abort', async () => {
    const f = fixture();
    let finish!: (value: AppResult<void>) => void;
    f.services.board.change = vi.fn(
      () =>
        new Promise<AppResult<void>>((resolve) => {
          finish = resolve;
        }),
    );
    const effect = vi.fn();
    const { result } = renderHook(() => useBoardController(f.services, effect));
    act(() => f.sessions[0]!(true));
    act(() => f.boards[0]!({ ok: true, value: board }));
    act(() => {
      void result.current.change({
        key: 'opening',
        before: null,
        after: { state: 'submitted' },
      });
    });
    act(() => f.sessions[0]!(false));
    await act(async () => finish({ ok: true, value: undefined }));
    await waitFor(() => expect(result.current.state.phase).toBe('signedOut'));
    expect(effect).not.toHaveBeenCalled();
  });
});

it('moves a saved opening between tabs and undoes it without a new snapshot', async () => {
  const f = fixture();
  const onAction = vi.fn();
  const onReload = vi.fn();
  function LiveScreen() {
    const controller = useBoardController(f.services, onAction);
    return <TrackerScreen {...controller} onReload={onReload} />;
  }
  render(<LiveScreen />);
  act(() => f.sessions[0]!(true));
  act(() => f.boards[0]!({ ok: true, value: board }));
  const card = screen.getByRole('article');
  fireEvent.click(within(card).getByText('פרטים'));
  fireEvent.change(within(card).getByLabelText('סטטוס הגשה'), {
    target: { value: 'submitted' },
  });
  await waitFor(() => expect(screen.queryByRole('article')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'הוגשו 1' }));
  expect(screen.getByRole('article')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'ביטול השינוי האחרון' }));
  await waitFor(() => expect(screen.queryByRole('article')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'להגשה 1' }));
  expect(screen.getByRole('article')).toBeVisible();
  expect(f.services.board.change).toHaveBeenCalledTimes(2);
  expect(onReload).not.toHaveBeenCalled();
});
it('does not overwrite a different status already received from the listener', async () => {
  const f = fixture();
  let finish!: (value: AppResult<void>) => void;
  f.services.board.change = vi.fn(
    () =>
      new Promise<AppResult<void>>((resolve) => {
        finish = resolve;
      }),
  );
  const effect = vi.fn();
  const { result } = renderHook(() => useBoardController(f.services, effect));
  act(() => f.sessions[0]!(true));
  act(() => f.boards[0]!({ ok: true, value: board }));
  act(() => {
    void result.current.change({
      key: 'opening',
      before: null,
      after: { state: 'submitted' },
    });
  });
  act(() =>
    f.boards[0]!({
      ok: true,
      value: {
        ...board,
        statuses: { opening: { state: 'confirmed' } },
      },
    }),
  );
  await act(async () => finish({ ok: true, value: undefined }));
  expect(result.current.state.board?.statuses.opening?.state).toBe('confirmed');
});

it.each(['interview', 'rejected'] as const)(
  'can record and undo %s for a manual submission without an imported application',
  async (state) => {
    const f = fixture();
    const announce = vi.fn();
    function Applications() {
      const controller = useBoardController(f.services, announce);
      return (
        <TrackerScreen
          {...controller}
          fragment="applications"
          onReload={vi.fn()}
        />
      );
    }
    render(<Applications />);
    const submitted = { state: 'submitted', resume: 'resume.pdf' } as const;
    act(() => f.sessions[0]!(true));
    act(() =>
      f.boards[0]!({
        ok: true,
        value: { ...board, applications: [], statuses: { opening: submitted } },
      }),
    );
    fireEvent.change(screen.getByLabelText('סטטוס הגשה'), {
      target: { value: state },
    });
    const outcome = { state, resume: 'resume.pdf' };
    await waitFor(() =>
      expect(screen.getByLabelText('סטטוס הגשה')).toHaveValue(state),
    );
    expect(f.services.board.change).toHaveBeenCalledWith(
      { key: 'history:opening', before: null, after: outcome },
      expect.any(AbortSignal),
    );
    expect(screen.getByLabelText('קורות חיים שנשלחו')).toHaveValue(
      'resume.pdf',
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'ביטול השינוי האחרון' }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('סטטוס הגשה')).toHaveValue('submitted'),
    );
    expect(f.services.board.change).toHaveBeenLastCalledWith(
      { key: 'history:opening', before: outcome, after: null },
      expect.any(AbortSignal),
    );
  },
);
