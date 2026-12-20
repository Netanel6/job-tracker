'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TrackerServices } from '@/feature/tracker/domain/BoardRepository';
import { createTrackerServices } from './composition/tracker-client';
import { TrackerScreen } from '@/feature/tracker/presentation/TrackerScreen';
import { useBoardController } from '@/feature/tracker/presentation/useBoardController';
function observeHash(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}
const getFragment = () => window.location.hash.slice(1);

function Connected({ services }: { services: TrackerServices }) {
  const [announcement, setAnnouncement] = useState('');
  const controller = useBoardController(services, setAnnouncement);
  const fragment = useSyncExternalStore(observeHash, getFragment, () => '');
  const hasBoard = !!controller.state.board;
  useEffect(() => {
    if (!hasBoard || !fragment) return;
    const target = document.getElementById(fragment);
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  }, [fragment, hasBoard]);
  return (
    <>
      <TrackerScreen
        {...controller}
        fragment={fragment}
        onReload={() => window.location.reload()}
      />
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </>
  );
}
export function TrackerRoute() {
  const [services, setServices] = useState<TrackerServices | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    let active = true;
    void createTrackerServices(request.signal)
      .then((value) => {
        if (active) setServices(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      request.abort();
    };
  }, []);
  if (services) return <Connected services={services} />;
  return (
    <section className="cloud-access">
      <h1>לוח חיפוש עבודה</h1>
      <p role="status">
        {failed ? 'לא ניתן להתחבר כרגע. רענן את הדף ונסה שוב.' : 'מתחבר…'}
      </p>
    </section>
  );
}
