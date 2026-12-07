'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/core/designsystem/Button';
import type { Board, Status, StatusChange } from '../domain/Board';
import { applicationLedger, ledgerState } from '../domain/ApplicationLedger';
import type { BoardState } from './BoardModel';
import { SalaryExpectation, SalaryBasis } from './SalaryExpectation';
const scanDate = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  dateStyle: 'short',
  timeStyle: 'short',
});

function ScanTime({ value }: { value: string | undefined }) {
  return value ? (
    <time dateTime={value}>{scanDate.format(new Date(value))}</time>
  ) : (
    <span>טרם דווח</span>
  );
}

const openingStates = {
  open: 'טרם הוגשה',
  submitted: 'הוגשה · ממתין לאישור',
  confirmed: 'אישור קבלה מהמעסיק',
};
const historyStates = {
  unsubmitted: 'טרם הוגשה',
  applied: 'הוגש',
  receipt: 'אישור קבלה',
  interview: 'ראיון',
  rejected: 'דחייה',
  decision: 'ממתין להחלטה',
};
const openingViews = [
  ['ready', 'להגשה'],
  ['applied', 'הוגשו'],
  ['closed', 'סגורות'],
  ['all', 'הכול'],
] as const;
type OpeningView = (typeof openingViews)[number][0];
const openingDate = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  day: 'numeric',
  month: 'numeric',
});
const availabilityStates = { open: 'פתוחה', closed: 'נסגרה/בוטלה' };
const tracks = { tech: 'הייטק', general: 'כללי ויציב', unknown: 'טרם סווג' };
const resumeUrl = (id: string) =>
  'https://chatgpt.com/library?file_id=' +
  encodeURIComponent(id) +
  '&account_id=personal';
function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
function Select({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  options: Readonly<Record<string, string>>;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="control">
      {label}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
function StatusControls({
  board,
  recordKey,
  availabilityKey,
  value,
  disabled,
  change,
}: {
  board: Board;
  recordKey: string;
  availabilityKey: string;
  value: Status;
  disabled: boolean;
  change: (change: StatusChange) => void;
}) {
  function save(key: string, after: Status | null) {
    change({ key, before: board.statuses[key] ?? null, after });
  }
  const history = recordKey.startsWith('history:');
  return (
    <div className="status-controls">
      <Select
        label="סטטוס הגשה"
        value={value.state}
        options={history ? historyStates : openingStates}
        disabled={disabled}
        onChange={(state) =>
          save(
            recordKey,
            !history && state === 'open'
              ? null
              : {
                  state: state as Status['state'],
                  ...(value.resume !== undefined
                    ? { resume: value.resume }
                    : {}),
                },
          )
        }
      />
      <Select
        label="מצב המשרה"
        value={board.statuses[availabilityKey]?.state ?? 'open'}
        options={availabilityStates}
        disabled={disabled}
        onChange={(state) =>
          save(availabilityKey, { state: state as 'open' | 'closed' })
        }
      />
      {!['open', 'unsubmitted', 'decision'].includes(value.state) && (
        <Select
          label="קורות חיים שנשלחו"
          value={value.resume ?? ''}
          options={{
            '': 'לא תועד',
            ...Object.fromEntries(
              board.resumes.map((cv) => [cv.file, cv.file]),
            ),
            ...(value.resume ? { [value.resume]: value.resume } : {}),
          }}
          disabled={disabled}
          onChange={(resume) =>
            save(recordKey, {
              state: value.state,
              resume,
            })
          }
        />
      )}
    </div>
  );
}
function linkedOpeningId() {
  const hash = typeof window === 'undefined' ? '' : window.location.hash;
  return hash.startsWith('#job-') ? hash.slice(1) : '';
}
function BoardContent({
  board,
  busy,
  change,
}: {
  board: Board;
  busy: boolean;
  change: (change: StatusChange) => void;
}) {
  const [query, setQuery] = useState('');
  const [track, setTrack] = useState('');
  const [openingView, setOpeningView] = useState<OpeningView>(() =>
    linkedOpeningId() ? 'all' : 'ready',
  );
  useEffect(() => {
    const id = linkedOpeningId();
    if (id) document.getElementById(id)?.scrollIntoView?.();
  }, []);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');
  const [historyAvailability, setHistoryAvailability] = useState('');
  const [source, setSource] = useState('');
  const disabled = busy || !board.connected;
  const { entries, byOpening } = applicationLedger(board);
  function openingGroup(id: string): Exclude<OpeningView, 'all'> {
    const entry = byOpening.get(id)!;
    if (board.statuses[entry.availabilityKey]?.state === 'closed')
      return 'closed';
    return ['open', 'unsubmitted', 'decision'].includes(entry.status.state)
      ? 'ready'
      : 'applied';
  }
  const openingCounts = {
    ready: 0,
    applied: 0,
    closed: 0,
    all: board.openings.length,
  };
  for (const job of board.openings) openingCounts[openingGroup(job.id)]++;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const openings = board.openings
    .filter((job) => {
      const searchable = [job.company, job.role, job.location]
        .join(' ')
        .toLowerCase();
      return (
        (openingView === 'all' || openingGroup(job.id) === openingView) &&
        (!track || job.track === track) &&
        terms.every((term) => searchable.includes(term))
      );
    })
    .sort(
      (a, b) =>
        (b.addedAt ? Date.parse(b.addedAt) : 0) -
          (a.addedAt ? Date.parse(a.addedAt) : 0) ||
        a.company.localeCompare(b.company, 'he') ||
        a.id.localeCompare(b.id),
    );
  function clearOpeningFilters() {
    setQuery('');
    setTrack('');
  }
  const applications = entries.filter(
    ({ row, status, availabilityKey }) =>
      (row.company + ' ' + row.role)
        .toLowerCase()
        .includes(historyQuery.trim().toLowerCase()) &&
      (!historyFilter || ledgerState(status) === historyFilter) &&
      (!source || row.origin === source) &&
      (!historyAvailability ||
        (board.statuses[availabilityKey]?.state ?? 'open') ===
          historyAvailability),
  );
  return (
    <>
      <header className="top">
        <div className="shell bar">
          <strong className="board-brand">
            <span className="brand-mark" aria-hidden="true">
              ל
            </span>
            <span>לוח חיפוש עבודה</span>
          </strong>
          <nav aria-label="ניווט בלוח">
            <a href="#openings">משרות</a>
            <a href="#applications">מעקב הגשות</a>
            <a href="#resumes">קורות חיים</a>
          </nav>
          <span className="private">לוח פרטי</span>
        </div>
      </header>
      <main className="shell">
        <section className="hero">
          <div>
            <p className="eyebrow">לוח משרות · מרחב פרטי</p>
            <h1>המשרות של נתנאל</h1>
            <p>מעקב מרוכז אחר הזדמנויות, הגשות ומצב המשרות.</p>
          </div>
        </section>
        <section id="openings" aria-labelledby="openings-title">
          <h2 id="openings-title" className="sr-only">
            משרות לבחינה
          </h2>
          <div className="opening-views" role="group" aria-label="תצוגת משרות">
            {openingViews.map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={openingView === key}
                onClick={() => setOpeningView(key)}
              >
                {label} <span>{openingCounts[key]}</span>
              </button>
            ))}
          </div>
          <div className="filters opening-filters">
            <label>
              חיפוש משרה
              <input
                type="search"
                placeholder="חברה, תפקיד או עיר"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <Select
              label="מסלול"
              value={track}
              options={{ '': 'כל המסלולים', ...tracks }}
              onChange={setTrack}
            />
          </div>
          <div className="opening-results">
            <p role="status">
              {openings.length} מתוך {openingCounts[openingView]} משרות בתצוגה ·
              החדשות קודם
            </p>
            {(query || track) && (
              <button type="button" onClick={clearOpeningFilters}>
                ניקוי חיפוש וסינון
              </button>
            )}
          </div>
          <div className="grid">
            {openings.length > 0 && (
              <div className="opening-column-labels" aria-hidden="true">
                <span>תפקיד וחברה</span>
                <span>מיקום</span>
                <span>מסלול</span>
                <span>זמינות</span>
                <span>שלב</span>
                <span>הערכת שכר</span>
              </div>
            )}
            {openings.map((job) => {
              const { status, recordKey, availabilityKey } = byOpening.get(
                job.id,
              )!;
              const closed = openingGroup(job.id) === 'closed';
              const cv = board.resumes.find((cv) => cv.id === job.cv);
              return (
                <article
                  className="opening-card"
                  key={job.id}
                  id={'job-' + job.id}
                >
                  <div className="opening-row">
                    <div className="opening-heading">
                      <span className="company-mark" aria-hidden="true">
                        {job.company.trim().slice(0, 2)}
                      </span>
                      <div>
                        <h3 dir="auto">{job.role}</h3>
                        <p className="opening-company" dir="auto">
                          {job.company}
                        </p>
                        {job.addedAt && (
                          <time className="opening-date" dateTime={job.addedAt}>
                            נוספה ב־{openingDate.format(new Date(job.addedAt))}
                          </time>
                        )}
                      </div>
                    </div>
                    <div className="opening-meta">
                      <span className="opening-field-label">מיקום</span>
                      <span className="opening-location" dir="auto">
                        {job.location || 'לא צוין'}
                      </span>
                    </div>
                    <div className="opening-meta">
                      <span className="opening-field-label">מסלול</span>
                      <span>{tracks[job.track]}</span>
                    </div>
                    <div className="opening-meta">
                      <span className="opening-field-label">זמינות</span>
                      <span
                        className={'badge ' + (closed ? 'rejected' : 'receipt')}
                      >
                        {closed
                          ? availabilityStates.closed
                          : availabilityStates.open}
                      </span>
                    </div>
                    <div className="opening-meta">
                      <span className="opening-field-label">שלב</span>
                      <span
                        className={
                          'opening-progress badge progress-' + status.state
                        }
                      >
                        {openingStates[
                          status.state as keyof typeof openingStates
                        ] ??
                          historyStates[
                            status.state as keyof typeof historyStates
                          ]}
                      </span>
                    </div>
                    <SalaryExpectation role={job.role} />
                  </div>
                  <div className="opening-actions">
                    <a
                      className="opening-primary"
                      href={job.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {closed ? 'צפייה במודעה שנסגרה' : 'פתיחת המשרה'}
                    </a>
                  </div>
                  {job.checkDuplicate && !closed && (
                    <p className="opening-location">
                      כדאי לבדוק שלא הוגשה כבר מועמדות.
                    </p>
                  )}
                  <details className="opening-details">
                    <summary>פרטי המשרה ועדכון סטטוס</summary>
                    <div className="opening-details-body">
                      {job.fit && (
                        <p>
                          <strong>למה זה מתאים:</strong> {job.fit}
                        </p>
                      )}
                      {job.gap && (
                        <p className="opening-gap">
                          <strong>פערים שכדאי לבדוק:</strong> {job.gap}
                        </p>
                      )}
                      <SalaryBasis role={job.role} />
                      <dl>
                        <dt>מקור</dt>
                        <dd>
                          <Link href={job.url}>{job.source}</Link>
                        </dd>
                        {cv && (
                          <>
                            <dt>קורות חיים מוצעים</dt>
                            <dd>
                              <Link href={resumeUrl(cv.libraryId)}>
                                {cv.file}
                              </Link>
                            </dd>
                          </>
                        )}
                        {job.portfolio &&
                          board.resumes
                            .filter((cv) => cv.id === 'portfolio')
                            .map((cv) => (
                              <dd key={cv.id}>
                                <Link href={resumeUrl(cv.libraryId)}>
                                  {cv.file}
                                </Link>
                              </dd>
                            ))}
                      </dl>
                      <StatusControls
                        board={board}
                        recordKey={recordKey}
                        availabilityKey={availabilityKey}
                        value={status}
                        disabled={disabled}
                        change={change}
                      />
                      <a
                        href={'#job-' + job.id}
                        aria-label={'קישור למשרה ' + job.company}
                      >
                        קישור לכרטיס
                      </a>
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
          {!openings.length && (
            <div className="opening-empty">
              <p>לא נמצאו משרות בתצוגה הזו.</p>
              {openingView !== 'all' && (
                <button type="button" onClick={() => setOpeningView('all')}>
                  חיפוש בכל המשרות
                </button>
              )}
            </div>
          )}
        </section>
        <section className="scan-overview" aria-labelledby="scan-title">
          <h2 id="scan-title">סריקה ועדכונים</h2>
          <dl className="datebox" aria-label="סריקות וסנכרון">
            <div>
              <dt>סריקת מייל אחרונה</dt>
              <dd>
                <ScanTime value={board.mailScanAt} />
              </dd>
            </div>
            <div>
              <dt>סריקת משרות אחרונה</dt>
              <dd>
                <ScanTime value={board.jobsScanAt} />
              </dd>
              {board.jobsAdded !== undefined && (
                <dd className="scan-detail">
                  {board.jobsAdded === 0
                    ? 'לא נוספו משרות'
                    : `משרות שנוספו: ${board.jobsAdded}`}
                </dd>
              )}
            </div>
            <div>
              <dt>עדכוני מייל בלוח</dt>
              <dd>
                <ScanTime value={board.scannedAt} />
              </dd>
              {board.mailSyncPending !== undefined && (
                <dd className="scan-detail">
                  {board.mailSyncPending === 0
                    ? 'אין עדכונים ממתינים'
                    : `עדכונים שטרם נשמרו: ${board.mailSyncPending}`}
                </dd>
              )}
            </div>
          </dl>
        </section>
        <section id="applications" aria-labelledby="applications-title">
          <h2 id="applications-title">מעקב הגשות</h2>
          <div className="metrics">
            {[
              [
                'הגשות',
                entries.filter(
                  ({ status }) =>
                    !['decision', 'unsubmitted', 'open'].includes(
                      ledgerState(status),
                    ),
                ).length,
              ],
              [
                'אישורי קבלה',
                entries.filter(
                  ({ status }) => ledgerState(status) === 'receipt',
                ).length,
              ],
              [
                'ראיונות',
                entries.filter(
                  ({ status }) => ledgerState(status) === 'interview',
                ).length,
              ],
              [
                'דחיות',
                entries.filter(
                  ({ status }) => ledgerState(status) === 'rejected',
                ).length,
              ],
            ].map(([label, count]) => (
              <div className="metric" key={label}>
                <b>{count}</b>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <div className="filters">
            <label>
              חיפוש במעקב
              <input
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
              />
            </label>
            <Select
              label="סינון הגשות במעקב"
              value={historyFilter}
              options={{ '': 'כל הסטטוסים', ...historyStates }}
              onChange={setHistoryFilter}
            />
            <Select
              label="סינון מקור"
              value={source}
              options={{
                '': 'כל המקורות',
                ...Object.fromEntries(
                  entries.map(({ row }) => [row.origin, row.origin]),
                ),
              }}
              onChange={setSource}
            />
            <Select
              label="סינון מצב במעקב"
              value={historyAvailability}
              options={{ '': 'כל המצבים', ...availabilityStates }}
              onChange={setHistoryAvailability}
            />
          </div>
          <p>
            {applications.length} מתוך {entries.length} רשומות
          </p>
          <div className="ledger table-scroll">
            <table
              className="application-table"
              role="table"
              aria-label="מעקב הגשות"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    חברה ומשרה
                  </th>
                  <th scope="col" role="columnheader">
                    סטטוס
                  </th>
                  <th scope="col" role="columnheader">
                    מקור ותאריך
                  </th>
                  <th scope="col" role="columnheader">
                    פרטים
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {applications.map(
                  ({ row, status, recordKey, availabilityKey }) => {
                    return (
                      <tr key={row.id} id={'application-' + row.id} role="row">
                        <td role="cell">
                          <strong dir="auto">{row.company}</strong>
                          <small dir="auto">{row.role}</small>
                          <small>{tracks[row.track]}</small>
                        </td>
                        <td role="cell">
                          <StatusControls
                            board={board}
                            recordKey={recordKey}
                            availabilityKey={availabilityKey}
                            value={status}
                            disabled={disabled}
                            change={change}
                          />
                        </td>
                        <td role="cell">
                          <span className="mobile-label" aria-hidden="true">
                            מקור ותאריך
                          </span>
                          {row.origin}
                          <small>
                            {status.state === 'unsubmitted'
                              ? 'טרם הוגשה'
                              : (row.date ?? 'לא תועד')}
                          </small>
                        </td>
                        <td role="cell">
                          <details>
                            <summary>פרטי המועמדות</summary>
                            {row.summary && <p>{row.summary}</p>}
                            {row.salary && <p>שכר שתועד: {row.salary}</p>}
                            <SalaryExpectation role={row.role} />
                            <SalaryBasis role={row.role} />
                            {row.links.map(([label, url]) => (
                              <p key={url}>
                                <Link href={url}>{label}</Link>
                              </p>
                            ))}
                            {status.state === 'decision' && (
                              <p>טרם הוחלט אם להגיש ידנית.</p>
                            )}
                          </details>
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
          {!applications.length && <p>לא נמצאו רשומות לפי הסינון.</p>}
        </section>
        <section id="resumes">
          <h2>קורות חיים וקבצים</h2>
          <ul>
            {board.resumes.map((cv) => (
              <li key={cv.id}>
                <Link href={resumeUrl(cv.libraryId)}>{cv.file}</Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
export function TrackerScreen({
  state,
  authenticate,
  change,
  onReload,
}: {
  state: BoardState;
  authenticate: (signingIn: boolean) => void;
  change: (change: StatusChange, undo?: boolean) => void;
  onReload: () => void;
}) {
  if (state.phase === 'signedOut' || state.phase === 'connecting')
    return (
      <section className="cloud-access">
        <h1>לוח חיפוש עבודה</h1>
        <p>התחבר עם חשבון Google שלך כדי לפתוח את הלוח.</p>
        <Button
          disabled={state.busy || state.phase === 'connecting'}
          onClick={() => authenticate(true)}
        >
          כניסה עם Google
        </Button>
        {state.error && <p role="alert">{state.error}</p>}
      </section>
    );
  return (
    <>
      <div className="cloud-session">
        <span role="status">
          {state.board?.connected
            ? 'מחובר · מסונכרן בענן'
            : state.phase === 'loading'
              ? 'טוען את הלוח…'
              : 'ממתין לחיבור לענן'}
        </span>
        <Button disabled={state.busy} onClick={() => authenticate(false)}>
          התנתקות
        </Button>
      </div>
      {state.error && (
        <div className="shell" role="alert">
          {state.error}
        </div>
      )}
      {state.phase === 'error' && (
        <p className="shell">
          <Button onClick={onReload}>טעינה מחדש</Button>
        </p>
      )}
      {state.board && (
        <BoardContent board={state.board} busy={state.busy} change={change} />
      )}
      {state.undo && (
        <div className="status-notice">
          <span>העדכון נשמר</span>
          <Button
            disabled={state.busy || !state.board?.connected}
            onClick={() => {
              if (state.undo)
                change(
                  {
                    key: state.undo.key,
                    before: state.undo.after,
                    after: state.undo.before,
                  },
                  true,
                );
            }}
          >
            ביטול השינוי האחרון
          </Button>
        </div>
      )}
    </>
  );
}
