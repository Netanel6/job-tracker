export type Track = 'tech' | 'general' | 'unknown';
export type ApplicationState =
  | 'open'
  | 'submitted'
  | 'confirmed'
  | 'unsubmitted'
  | 'applied'
  | 'receipt'
  | 'interview'
  | 'rejected'
  | 'decision';
export type Status = Readonly<{
  state: ApplicationState | 'closed';
  resume?: string;
}>;
export type Opening = Readonly<{
  id: string;
  addedAt?: string;
  company: string;
  role: string;
  track: Track;
  location: string;
  cv: string;
  fit: string;
  gap: string;
  url: string;
  source: string;
  portfolio: boolean;
  checkDuplicate: boolean;
}>;
export type Application = Readonly<{
  id: string;
  company: string;
  role: string;
  track: Track;
  status: ApplicationState;
  origin: string;
  date: string | null;
  resume: string | null;
  summary: string;
  salary: string;
  links: readonly (readonly [string, string])[];
}>;
export type Resume = Readonly<{ id: string; file: string; libraryId: string }>;
export type Board = Readonly<{
  ownerEmail: string;
  jobsScanAt?: string;
  jobsAdded?: number;
  jobScanCoverage?: {
    checked: number;
    total: number;
    errors: number;
    uncovered: number;
  };
  openings: readonly Opening[];
  applications: readonly Application[];
  resumes: readonly Resume[];
  statuses: Readonly<Record<string, Status>>;
  connected: boolean;
}>;
export type StatusChange = Readonly<{
  key: string;
  before: Status | null;
  after: Status | null;
}>;
export function sameStatus(a: Status | null, b: Status | null) {
  return a?.state === b?.state && a?.resume === b?.resume;
}
export function applicationStatus(
  row: Application,
  statuses: Board['statuses'],
  openingId = row.id,
): Status {
  const linked = statuses[openingId];
  const resume = linked?.resume ?? row.resume;
  const own = statuses['history:' + row.id];
  if (own)
    return own.state === 'unsubmitted'
      ? { state: own.state }
      : { ...(resume !== null ? { resume } : {}), ...own };
  const linkedState =
    linked?.state === 'confirmed'
      ? 'receipt'
      : linked?.state === 'submitted'
        ? 'applied'
        : undefined;
  const state =
    row.status === 'interview' ||
    row.status === 'rejected' ||
    row.status === 'receipt'
      ? row.status
      : (linkedState ?? row.status);
  return { state, ...(resume !== null ? { resume } : {}) };
}
