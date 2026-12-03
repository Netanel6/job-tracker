'use client';
import { useEffect, useState } from 'react';
import type { TrackerServices } from '@/feature/tracker/domain/BoardRepository';
import { createTrackerServices } from './composition/tracker-client';
import { TrackerScreen } from '@/feature/tracker/presentation/TrackerScreen';
import { useBoardController } from '@/feature/tracker/presentation/useBoardController';
function Connected({ services }: { services: TrackerServices }) {
  const [announcement, setAnnouncement] = useState('');
  const controller = useBoardController(services, setAnnouncement);
  return (
    <>
      <TrackerScreen
        {...controller}
        onReload={() => window.location.reload()}
        onCopy={(text) => {
          void navigator.clipboard.writeText(text).then(
            () => setAnnouncement('הבקשה הועתקה.'),
            () =>
              setAnnouncement(
                'ההעתקה נכשלה. אפשר לסמן ולהעתיק את הטקסט ידנית.',
              ),
          );
        }}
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
