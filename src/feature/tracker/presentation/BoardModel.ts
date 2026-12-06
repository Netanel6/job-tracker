import { sameStatus, type Board, type StatusChange } from '../domain/Board';
export type BoardState = Readonly<{
  phase: 'connecting' | 'signedOut' | 'loading' | 'ready' | 'error';
  board: Board | null;
  busy: boolean;
  error: string | null;
  undo: StatusChange | null;
}>;
export const initialBoardState: BoardState = {
  phase: 'connecting',
  board: null,
  busy: false,
  error: null,
  undo: null,
};
export type BoardEvent =
  | { type: 'session'; signedIn: boolean }
  | { type: 'loaded'; board: Board }
  | { type: 'failed'; message: string }
  | { type: 'busy' }
  | { type: 'saved'; change: StatusChange; undo: boolean }
  | { type: 'settled'; message: string | null };
export function boardReducer(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'session':
      return {
        ...initialBoardState,
        phase: event.signedIn ? 'loading' : 'signedOut',
      };
    case 'loaded':
      return { ...state, phase: 'ready', board: event.board, error: null };
    case 'failed':
      return {
        ...state,
        phase: 'error',
        board: null,
        busy: false,
        error: event.message,
      };
    case 'busy':
      return { ...state, busy: true, error: null };
    case 'saved': {
      const { board } = state;
      const { key, before, after } = event.change;
      if (!board) return { ...state, busy: false };
      const current = board.statuses[key] ?? null;
      let nextBoard = board;
      // The transaction succeeded; the live listener may not have caught up yet.
      // Keep a different value already delivered by the listener.
      if (sameStatus(current, before) && !sameStatus(current, after)) {
        const statuses = { ...board.statuses };
        if (after) statuses[key] = after;
        else delete statuses[key];
        nextBoard = { ...board, statuses };
      }
      return {
        ...state,
        board: nextBoard,
        busy: false,
        undo:
          !event.undo && sameStatus(nextBoard.statuses[key] ?? null, after)
            ? event.change
            : null,
      };
    }
    case 'settled':
      return { ...state, busy: false, error: event.message };
  }
}
