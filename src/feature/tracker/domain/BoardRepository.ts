import type { AppResult } from '@/core/result/AppResult';
import type { Board, StatusChange } from './Board';
export interface BoardRepository {
  subscribe(next: (result: AppResult<Board>) => void): () => void;
  change(change: StatusChange, signal: AbortSignal): Promise<AppResult<void>>;
}
export interface SessionRepository {
  observe(next: (signedIn: boolean) => void, failed: () => void): () => void;
  signIn(): Promise<AppResult<void>>;
  signOut(): Promise<AppResult<void>>;
}
export type TrackerServices = Readonly<{
  board: BoardRepository;
  session: SessionRepository;
}>;
