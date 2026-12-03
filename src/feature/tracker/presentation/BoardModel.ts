import type { Board, StatusChange } from '../domain/Board';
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
    case 'saved':
      return { ...state, busy: false, undo: event.undo ? null : event.change };
    case 'settled':
      return { ...state, busy: false, error: event.message };
  }
}
