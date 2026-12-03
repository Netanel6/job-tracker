'use client';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { TrackerServices } from '../domain/BoardRepository';
import type { StatusChange } from '../domain/Board';
import { boardReducer, initialBoardState } from './BoardModel';
export function useBoardController(
  services: TrackerServices,
  onAction: (message: string) => void,
) {
  const [state, dispatch] = useReducer(boardReducer, initialBoardState);
  const owner = useRef({
    active: false,
    generation: 0,
    busy: false,
    request: null as AbortController | null,
  });
  const action = useRef(onAction);
  useEffect(() => {
    action.current = onAction;
  }, [onAction]);
  useEffect(() => {
    const current = owner.current;
    current.active = true;
    let alive = true;
    let stopBoard = () => {};
    const stopSession = services.session.observe(
      (signedIn) => {
        if (!alive) return;
        current.generation++;
        current.request?.abort();
        current.busy = false;
        stopBoard();
        dispatch({ type: 'session', signedIn });
        if (!signedIn) return;
        const generation = current.generation;
        stopBoard = services.board.subscribe((result) => {
          if (!current.active || generation !== current.generation) return;
          if (result.ok) dispatch({ type: 'loaded', board: result.value });
          else
            dispatch({
              type: 'failed',
              message:
                result.error.code === 'FORBIDDEN'
                  ? 'הלוח זמין לחשבון הבעלים בלבד.'
                  : 'לא ניתן לטעון את הלוח. בדוק את החיבור ונסה שוב.',
            });
        });
      },
      () => {
        if (alive)
          dispatch({
            type: 'failed',
            message: 'ההתחברות לא הושלמה. רענן את הדף ונסה שוב.',
          });
      },
    );
    return () => {
      alive = false;
      current.active = false;
      current.generation++;
      current.request?.abort();
      stopBoard();
      stopSession();
    };
  }, [services]);
  const authenticate = useCallback(
    async (signingIn: boolean) => {
      const current = owner.current;
      if (!current.active || current.busy) return;
      current.busy = true;
      const generation = current.generation;
      dispatch({ type: 'busy' });
      const result = await (signingIn
        ? services.session.signIn()
        : services.session.signOut());
      if (!current.active || generation !== current.generation) return;
      current.busy = false;
      dispatch({
        type: 'settled',
        message: result.ok ? null : 'הפעולה לא הושלמה. נסה שוב.',
      });
    },
    [services],
  );
  const change = useCallback(
    async (change: StatusChange, undo = false) => {
      const current = owner.current;
      if (!current.active || current.busy || !state.board?.connected) return;
      current.busy = true;
      const generation = current.generation;
      const request = new AbortController();
      current.request = request;
      dispatch({ type: 'busy' });
      const timer = setTimeout(() => request.abort(), 15000);
      const aborted = new Promise<null>((resolve) =>
        request.signal.addEventListener('abort', () => resolve(null), {
          once: true,
        }),
      );
      const result = await Promise.race([
        services.board.change(change, request.signal),
        aborted,
      ]);
      clearTimeout(timer);
      if (!current.active || generation !== current.generation) return;
      current.busy = false;
      if (!result) {
        dispatch({
          type: 'settled',
          message:
            'לא התקבל אישור לשמירה בזמן. בדוק את הסטטוס המסונכרן לפני ניסיון נוסף.',
        });
        return;
      }
      if (!result.ok) {
        dispatch({
          type: 'settled',
          message:
            result.error.code === 'BAD_REQUEST'
              ? 'הסטטוס השתנה במכשיר אחר. בדוק אותו ונסה שוב.'
              : 'העדכון לא נשמר. בדוק את החיבור.',
        });
        return;
      }
      dispatch({ type: 'saved', change, undo });
      action.current(undo ? 'השינוי בוטל.' : 'העדכון נשמר בענן.');
    },
    [services, state.board?.connected],
  );
  return { state, authenticate, change };
}
