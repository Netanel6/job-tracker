import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  query,
  orderBy,
  limit,
  type Firestore,
  type DocumentData,
  type QuerySnapshot,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { appError, type AppResult } from '@/core/result/AppResult';
import type { Board, StatusChange } from '../domain/Board';
import { sameStatus } from '../domain/Board';
import type {
  BoardRepository,
  SessionRepository,
} from '../domain/BoardRepository';
import {
  decodeApplication,
  decodeMetadata,
  decodeJobScanReport,
  decodeOpening,
  decodeResume,
  decodeStatus,
} from './board-decoder';
function failure(error: unknown): AppResult<never> {
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String(error.code)
      : '';
  return {
    ok: false,
    error: appError(
      code.includes('permission-denied')
        ? 'FORBIDDEN'
        : code === 'conflict'
          ? 'BAD_REQUEST'
          : 'NETWORK',
    ),
  };
}
export function createSessionRepository(auth: Auth): SessionRepository {
  return {
    observe(next, failed) {
      let active = true;
      void getRedirectResult(auth).catch(() => {
        if (active) failed();
      });
      const unsubscribe = onAuthStateChanged(
        auth,
        (user) => {
          if (active) next(!!user);
        },
        () => {
          if (active) failed();
        },
      );
      return () => {
        active = false;
        unsubscribe();
      };
    },
    async signIn() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await signInWithPopup(auth, provider);
        return { ok: true, value: undefined };
      } catch (error) {
        const code =
          typeof error === 'object' && error && 'code' in error
            ? error.code
            : '';
        if (
          code === 'auth/popup-closed-by-user' ||
          code === 'auth/cancelled-popup-request'
        )
          return { ok: true, value: undefined };
        if (code === 'auth/popup-blocked') {
          try {
            await signInWithRedirect(auth, provider);
            return { ok: true, value: undefined };
          } catch (cause) {
            return failure(cause);
          }
        }
        return failure(error);
      }
    },
    async signOut() {
      try {
        await signOut(auth);
        return { ok: true, value: undefined };
      } catch (error) {
        return failure(error);
      }
    },
  };
}
export function createBoardRepository(db: Firestore): BoardRepository {
  const board = doc(db, 'boards', 'career');
  return {
    subscribe(next) {
      let active = true;
      const snapshots = new Map<
        string,
        DocumentSnapshot<DocumentData> | QuerySnapshot<DocumentData>
      >();
      let latestReport: ReturnType<typeof decodeJobScanReport>;
      const disposers: (() => void)[] = [];
      const timer = setTimeout(() => {
        if (active && snapshots.size < 5)
          next({ ok: false, error: appError('TIMEOUT') });
      }, 15000);
      function emit() {
        if (!active || snapshots.size !== 5) return;
        clearTimeout(timer);
        try {
          const metadata = snapshots.get(
            'metadata',
          ) as DocumentSnapshot<DocumentData>;
          if (!metadata.exists()) {
            next({ ok: false, error: appError('NOT_FOUND') });
            return;
          }
          const rows = (key: string) =>
            (snapshots.get(key) as QuerySnapshot<DocumentData>).docs;
          const openings = rows('openings').map((d) =>
            decodeOpening(d.id, d.data()),
          );
          const resumes = rows('resumes').map((d) =>
            decodeResume(d.id, d.data()),
          );
          if (openings.some((job) => !resumes.some((cv) => cv.id === job.cv)))
            throw Error('Missing resume reference');
          const legacy = decodeMetadata(metadata.data());
          const report =
            latestReport?.jobsScanAt &&
            (!legacy.jobsScanAt ||
              Date.parse(latestReport.jobsScanAt) >=
                Date.parse(legacy.jobsScanAt))
              ? latestReport
              : undefined;
          const value: Board = {
            ...legacy,
            ...report,
            openings,
            resumes,
            applications: rows('applications').map((d) =>
              decodeApplication(d.id, d.data()),
            ),
            statuses: Object.fromEntries(
              rows('statuses').map((d) => [d.id, decodeStatus(d.id, d.data())]),
            ),
            connected: [...snapshots.values()].every(
              (s) => !s.metadata.fromCache && !s.metadata.hasPendingWrites,
            ),
          };
          next({ ok: true, value });
        } catch {
          next({ ok: false, error: appError('DECODING') });
        }
      }
      const fail = (error: unknown) => {
        if (active) {
          active = false;
          clearTimeout(timer);
          disposers.forEach((dispose) => dispose());
          next(failure(error));
        }
      };
      disposers.push(
        onSnapshot(
          board,
          { includeMetadataChanges: true },
          (snapshot) => {
            snapshots.set('metadata', snapshot);
            emit();
          },
          fail,
        ),
      );
      disposers.push(
        onSnapshot(
          query(
            collection(board, 'jobScanReports'),
            orderBy('jobsScanAt', 'desc'),
            limit(1),
          ),
          { includeMetadataChanges: false },
          (snapshot) => {
            latestReport = decodeJobScanReport(snapshot.docs[0]?.data());
            emit();
          },
          () => {
            latestReport = undefined;
            emit();
          },
        ),
      );
      for (const key of ['openings', 'applications', 'resumes', 'statuses'])
        disposers.push(
          onSnapshot(
            collection(board, key),
            { includeMetadataChanges: true },
            (snapshot) => {
              snapshots.set(key, snapshot);
              emit();
            },
            fail,
          ),
        );
      return () => {
        active = false;
        clearTimeout(timer);
        disposers.forEach((dispose) => dispose());
      };
    },
    async change(change: StatusChange, signal: AbortSignal) {
      try {
        if (!/^[A-Za-z0-9:_-]{1,100}$/.test(change.key))
          return { ok: false, error: appError('BAD_REQUEST') };
        if (change.after) decodeStatus(change.key, change.after);
        const target = doc(board, 'statuses', change.key);
        await runTransaction(
          db,
          async (transaction) => {
            if (signal.aborted) throw signal.reason;
            const snapshot = await transaction.get(target);
            if (signal.aborted) throw signal.reason;
            const current = snapshot.exists()
              ? decodeStatus(change.key, snapshot.data())
              : null;
            if (!sameStatus(current, change.before))
              throw Object.assign(Error('Changed elsewhere'), {
                code: 'conflict',
              });
            if (change.after) transaction.set(target, { ...change.after });
            else transaction.delete(target);
          },
          { maxAttempts: 3 },
        );
        return { ok: true, value: undefined };
      } catch (error) {
        return failure(error);
      }
    },
  };
}
