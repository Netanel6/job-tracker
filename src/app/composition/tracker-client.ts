'use client';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import {
  createBoardRepository,
  createSessionRepository,
} from '@/feature/tracker/data/firebase-repositories';
import { object, string } from '@/feature/tracker/data/board-decoder';
import type { TrackerServices } from '@/feature/tracker/domain/BoardRepository';
export async function createTrackerServices(
  signal: AbortSignal,
): Promise<TrackerServices> {
  const response = await fetch('/__/firebase/init.json', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw Error('Configuration unavailable');
  const data = object(await response.json());
  const config = {
    apiKey: string(data.apiKey),
    appId: string(data.appId),
    projectId: string(data.projectId),
    authDomain: string(data.authDomain),
  };
  if (
    config.projectId !== 'netanel-job-tracker' ||
    config.authDomain !== 'netanel-job-tracker.firebaseapp.com'
  )
    throw Error('Unexpected Firebase project');
  signal.throwIfAborted();
  const app = getApps().length ? getApp() : initializeApp(config);
  return {
    board: createBoardRepository(getFirestore(app)),
    session: createSessionRepository(getAuth(app)),
  };
}
