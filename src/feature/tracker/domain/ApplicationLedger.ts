import {
  applicationStatus,
  type Application,
  type ApplicationState,
  type Board,
  type Opening,
  type Status,
} from './Board';

type LedgerEntry = Readonly<{
  row: Application;
  status: Status;
  recordKey: string;
  availabilityKey: string;
}>;

export function ledgerState(status: Status): ApplicationState {
  if (status.state === 'submitted') return 'applied';
  if (status.state === 'confirmed') return 'receipt';
  return status.state === 'closed' ? 'unsubmitted' : status.state;
}

function identity(text: string) {
  return text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function sameListing(job: Opening, row: Application) {
  // Titles alone aren't an identity: employers can have multiple requisitions
  // for the same role. Require the same listing link and matching employer/role.
  return (
    Boolean(row.role.trim()) &&
    identity(job.company) === identity(row.company) &&
    identity(job.role) === identity(row.role) &&
    row.links.some(([, url]) => url === job.url)
  );
}

export function applicationLedger(board: Board) {
  const byOpening = new Map<string, LedgerEntry>();
  const jobsById = new Map(board.openings.map((job) => [job.id, job]));
  const paired = new Map<string, Opening>();
  const usedJobs = new Set<string>();
  for (const row of board.applications) {
    const job = jobsById.get(row.id);
    if (job) {
      paired.set(row.id, job);
      usedJobs.add(job.id);
    }
  }
  const candidates = new Map<string, Opening[]>();
  const requests = new Map<string, number>();
  for (const row of board.applications) {
    if (paired.has(row.id)) continue;
    const matches = board.openings.filter(
      (job) => !usedJobs.has(job.id) && sameListing(job, row),
    );
    candidates.set(row.id, matches);
    for (const job of matches)
      requests.set(job.id, (requests.get(job.id) ?? 0) + 1);
  }
  for (const [id, matches] of candidates) {
    const job = matches[0];
    if (matches.length === 1 && job && requests.get(job.id) === 1) {
      paired.set(id, job);
      usedJobs.add(job.id);
    }
  }
  const entries: LedgerEntry[] = board.applications.map((row) => {
    const job = paired.get(row.id);
    const recordKey = 'history:' + row.id;
    const historyAvailability = 'availability:' + recordKey;
    const openingAvailability = job && 'availability:' + job.id;
    const entry = {
      row,
      status: applicationStatus(row, board.statuses, job?.id),
      recordKey,
      availabilityKey:
        openingAvailability && !board.statuses[historyAvailability]
          ? openingAvailability
          : historyAvailability,
    };
    if (job) byOpening.set(job.id, entry);
    return entry;
  });
  for (const job of board.openings) {
    if (usedJobs.has(job.id)) continue;
    const historyKey = 'history:' + job.id;
    const override = board.statuses[historyKey];
    const opening = board.statuses[job.id];
    const availabilityKey = 'availability:' + job.id;
    const recordKey = override ? historyKey : job.id;
    const status =
      override?.state === 'unsubmitted'
        ? { state: override.state }
        : override
          ? { ...opening, ...override }
          : (opening ?? { state: 'open' });
    const entry: LedgerEntry = {
      row: {
        id: job.id,
        company: job.company,
        role: job.role,
        track: job.track,
        status: ledgerState(status),
        origin: 'כרטיס משרה',
        date: null,
        resume: null,
        summary: '',
        salary: '',
        links: [[job.source || 'מודעת המשרה', job.url]],
      },
      status,
      recordKey,
      availabilityKey,
    };
    byOpening.set(job.id, entry);
    if (status.state !== 'open' && status.state !== 'unsubmitted')
      entries.push(entry);
  }
  return { entries, byOpening };
}
