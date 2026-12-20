'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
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

const sections = {
  openings: 'משרות',
  applications: 'מעקב הגשות',
  resumes: 'קורות חיים',
};
function sectionFor(fragment: string) {
  if (fragment === 'applications' || fragment.startsWith('application-'))
    return 'applications';
  return fragment === 'resumes' ? 'resumes' : 'openings';
}

function JobScan({ board }: { board: Board }) {
  const [clock, setClock] = useState<number>();
  useEffect(() => {
    const refresh = () => setClock(Date.now());
    refresh();
    const id = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(id);
  }, []);
  if (!board.jobsScanAt) return null;
  const stale =
    clock !== undefined && clock - Date.parse(board.jobsScanAt) >= 3_600_000;
  return (
    <p className="job-scan">
      סריקת משרות אחרונה{' '}
      <time dateTime={board.jobsScanAt}>
        {scanDate.format(new Date(board.jobsScanAt))}
      </time>
      {stale && <span> · לא התקבל דיווח חדש בשעה האחרונה</span>}
      {board.jobsAdded !== undefined && (
        <span>
          {' '}
          ·{' '}
          {board.jobsAdded === 0
            ? 'לא נוספו משרות'
            : board.jobsAdded === 1
              ? 'נוספה משרה אחת'
              : `נוספו ${board.jobsAdded} משרות`}
        </span>
      )}
      {board.jobScanCoverage && (
        <span>
          {' · '}נבדקו {board.jobScanCoverage.checked} מתוך{' '}
          {board.jobScanCoverage.total} פידים
          {board.jobScanCoverage.errors > 0 &&
            ` · שגיאות: ${board.jobScanCoverage.errors}`}
          {board.jobScanCoverage.uncovered > 0 &&
            ` · מקורות ללא סריקה אוטומטית: ${board.jobScanCoverage.uncovered}`}
        </span>
      )}
    </p>
  );
}

const paths = {
  work: 'M4 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2 12q10 4 20 0M12 13v3',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  external: 'M6 18 18 6M7 6h11v11',
  down: 'm6 9 6 6 6-6',
  file: 'M14 2H5v20h14V7l-5-5ZM14 2v6h5M9 12h6M9 16h6',
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const openingStates = {
  open: 'טרם הוגשה',
  submitted: 'הוגשה',
  confirmed: 'אישור קבלה',
};
const historyStates = {
  unsubmitted: 'טרם הוגשה',
  applied: 'הוגשה',
  receipt: 'אישור קבלה',
  interview: 'ראיון',
  rejected: 'דחייה',
  decision: 'ממתין להחלטה',
};
const submittedStates = {
  ...openingStates,
  interview: historyStates.interview,
  rejected: historyStates.rejected,
};
const progressLabels: Record<Status['state'], string> = {
  ...openingStates,
  ...historyStates,
  closed: 'סגורה',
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
      <span>{label}</span>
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
  const options = history
    ? historyStates
    : value.state === 'open'
      ? openingStates
      : submittedStates;
  function updateProgress(state: string) {
    // Advanced outcomes belong to the history namespace even for a manual submission.
    const key =
      !history && (state === 'interview' || state === 'rejected')
        ? 'history:' + recordKey
        : recordKey;
    if (state === 'open') return save(key, null);
    save(key, {
      state: state as Status['state'],
      ...(state !== 'unsubmitted' && value.resume !== undefined
        ? { resume: value.resume }
        : {}),
    });
  }
  return (
    <div className="status-controls">
      <Select
        label="סטטוס הגשה"
        value={value.state}
        options={options}
        disabled={disabled}
        onChange={updateProgress}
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
type BoardProps = {
  board: Board;
  busy: boolean;
  change: (change: StatusChange) => void;
  fragment: string;
};
function BoardContent({ board, busy, change, fragment }: BoardProps) {
  const section = sectionFor(fragment);
  const [query, setQuery] = useState('');
  const [track, setTrack] = useState('');
  const [openingView, setOpeningView] = useState<OpeningView>(
    fragment.startsWith('job-') ? 'all' : 'ready',
  );
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');
  const [historyAvailability, setHistoryAvailability] = useState('');
  const disabled = busy || !board.connected;
  const { entries, byOpening } = useMemo(
    () => applicationLedger(board),
    [board],
  );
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
      (!historyAvailability ||
        (board.statuses[availabilityKey]?.state ?? 'open') ===
          historyAvailability),
  );
  return (
    <main className="shell" id={section} tabIndex={-1}>
      {section === 'openings' && (
        <section aria-labelledby="openings-title">
          <div className="section-title">
            <h2 id="openings-title">משרות</h2>
            <JobScan board={board} />
          </div>
          <div className="toolbar">
            <div
              className="opening-views"
              role="group"
              aria-label="תצוגת משרות"
            >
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
              <label className="search">
                <span className="sr-only">חיפוש משרה</span>
                <Icon name="search" />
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
          </div>
          {(query || track) && (
            <div className="results">
              <p role="status">
                {openings.length} מתוך {openingCounts[openingView]} משרות
              </p>
              <button type="button" onClick={clearOpeningFilters}>
                ניקוי חיפוש וסינון
              </button>
            </div>
          )}
          <div className="job-list">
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
                  tabIndex={-1}
                >
                  <div className="opening-row">
                    <div className="opening-heading">
                      <span
                        className="company-mark"
                        aria-hidden="true"
                        data-tone={job.company.charCodeAt(0) % 5}
                      >
                        {job.company.trim().slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <h3>
                          <bdi>{job.role}</bdi>
                        </h3>
                        <div className="company-line">
                          <bdi>{job.company}</bdi>
                          {job.location && <bdi>{job.location}</bdi>}
                          {job.addedAt && (
                            <time dateTime={job.addedAt}>
                              נוספה ב־
                              {openingDate.format(new Date(job.addedAt))}
                            </time>
                          )}
                        </div>
                        {job.checkDuplicate && !closed && (
                          <small className="warning">
                            כדאי לבדוק אם כבר הגשת מועמדות
                          </small>
                        )}
                      </div>
                    </div>
                    <div className="progress">
                      {closed && <span className="closed">סגורה</span>}
                      {(!closed ||
                        !['open', 'unsubmitted'].includes(status.state)) && (
                        <span>
                          {openingView === 'ready' &&
                          status.state !== 'decision'
                            ? tracks[job.track]
                            : progressLabels[status.state]}
                        </span>
                      )}
                    </div>
                    <SalaryExpectation role={job.role} compact />
                    <a
                      className="opening-primary"
                      href={job.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {closed ? 'צפייה במודעה שנסגרה' : 'פתיחת המשרה'}
                      <Icon name="external" />
                    </a>
                  </div>
                  <details className="opening-details">
                    <summary
                      aria-label={'פרטי המשרה ועדכון סטטוס – ' + job.company}
                    >
                      <span>פרטים</span>
                      <Icon name="down" />
                    </summary>
                    <div className="opening-details-body">
                      <StatusControls
                        board={board}
                        recordKey={recordKey}
                        availabilityKey={availabilityKey}
                        value={status}
                        disabled={disabled}
                        change={change}
                      />
                      <div className="notes">
                        {job.fit && (
                          <p>
                            <strong>למה המשרה מתאימה</strong> {job.fit}
                          </p>
                        )}
                        {job.gap && (
                          <p className="opening-gap">
                            <strong>מה כדאי לבדוק</strong> {job.gap}
                          </p>
                        )}
                        <SalaryBasis role={job.role} />
                        <dl>
                          <dt>מסלול</dt>
                          <dd>{tracks[job.track]}</dd>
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
                        <a
                          href={'#job-' + job.id}
                          aria-label={'קישור למשרה ' + job.company}
                        >
                          קישור לכרטיס
                        </a>
                      </div>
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
      )}
      {section === 'applications' && (
        <section aria-labelledby="applications-title">
          <div className="section-title">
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
          </div>
          <div className="filters history-filters">
            <label className="search">
              <span className="sr-only">חיפוש במעקב</span>
              <Icon name="search" />
              <input
                type="search"
                placeholder="חיפוש לפי חברה או תפקיד"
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
              label="סינון מצב במעקב"
              value={historyAvailability}
              options={{ '': 'כל המצבים', ...availabilityStates }}
              onChange={setHistoryAvailability}
            />
          </div>
          {(historyQuery || historyFilter || historyAvailability) && (
            <div className="results">
              <p role="status">
                {applications.length} מתוך {entries.length} רשומות
              </p>
              <button
                type="button"
                onClick={() => {
                  setHistoryQuery('');
                  setHistoryFilter('');
                  setHistoryAvailability('');
                }}
              >
                ניקוי חיפוש וסינון
              </button>
            </div>
          )}
          {applications.length > 0 && (
            <div className="ledger">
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
                      תאריך הגשה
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
                        <tr
                          key={row.id}
                          id={'application-' + row.id}
                          tabIndex={-1}
                          role="row"
                        >
                          <td role="cell">
                            <strong dir="auto">{row.company}</strong>
                            <small>
                              <bdi>{row.role}</bdi>
                            </small>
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
                              תאריך הגשה
                            </span>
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
          )}
          {!applications.length && (
            <p className="opening-empty">לא נמצאו רשומות בתצוגה הזו.</p>
          )}
        </section>
      )}
      {section === 'resumes' && (
        <section>
          <h2 className="section-title">קורות חיים וקבצים</h2>
          <ul className="resumes">
            {board.resumes.map((cv) => (
              <li key={cv.id}>
                <Link href={resumeUrl(cv.libraryId)}>
                  <Icon name="file" />
                  <bdi dir="auto">{cv.file}</bdi>
                  <Icon name="external" />
                </Link>
              </li>
            ))}
          </ul>
          {!board.resumes.length && (
            <p className="opening-empty">עדיין אין קבצים בלוח.</p>
          )}
        </section>
      )}
    </main>
  );
}
export function TrackerScreen({
  fragment = '',
  state,
  authenticate,
  change,
  onReload,
}: {
  fragment?: string;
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
      <header>
        <div className="shell bar">
          <h1>
            <span className="brand-mark">
              <Icon name="work" />
            </span>
            המשרות של נתנאל
          </h1>
          {state.board && (
            <nav aria-label="ניווט בלוח">
              {Object.entries(sections).map(([key, label]) => (
                <a
                  key={key}
                  href={'#' + key}
                  aria-current={
                    key === sectionFor(fragment) ? 'page' : undefined
                  }
                >
                  {label}
                </a>
              ))}
            </nav>
          )}
          <div className="session">
            <span
              role="status"
              className={state.board?.connected ? 'online' : ''}
            >
              {state.board?.connected
                ? 'מסונכרן'
                : state.phase === 'loading'
                  ? 'טוען את הלוח…'
                  : 'ממתין לחיבור'}
            </span>
            <Button disabled={state.busy} onClick={() => authenticate(false)}>
              התנתקות
            </Button>
          </div>
        </div>
      </header>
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
        <BoardContent
          key={/^(job|application)-/.test(fragment) ? fragment : 'board'}
          fragment={fragment}
          board={state.board}
          busy={state.busy}
          change={change}
        />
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
