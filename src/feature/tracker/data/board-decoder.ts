import type {
  Application,
  ApplicationState,
  Board,
  Opening,
  Resume,
  Status,
  Track,
} from '../domain/Board';
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid object');
  return value as Record<string, unknown>;
}
export function string(value: unknown): string {
  if (typeof value !== 'string') throw Error('Invalid string');
  return value;
}
function optional(value: unknown) {
  return value == null ? '' : string(value);
}
function nullable(value: unknown) {
  return value == null ? null : string(value);
}
function flag(value: unknown) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw Error('Invalid flag');
  return value;
}
export function safeUrl(value: unknown): string {
  const result = string(value);
  const url = new URL(result);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error('Unsafe URL');
  return result;
}
function track(value: unknown): Track {
  if (!['tech', 'general', 'unknown'].includes(string(value)))
    throw Error('Invalid track');
  return value as Track;
}
const states = [
  'open',
  'submitted',
  'confirmed',
  'unsubmitted',
  'applied',
  'receipt',
  'interview',
  'rejected',
  'decision',
];
function state(value: unknown): ApplicationState {
  if (!states.includes(string(value))) throw Error('Invalid state');
  return value as ApplicationState;
}
export function decodeOpening(id: string, value: unknown): Opening {
  const d = object(value);
  const addedAt = d.addedAt === undefined ? undefined : string(d.addedAt);
  if (addedAt !== undefined && !Number.isFinite(Date.parse(addedAt)))
    throw Error('Invalid opening date');
  return {
    id,
    ...(addedAt === undefined ? {} : { addedAt }),
    company: string(d.company),
    role: string(d.role),
    track: track(d.track),
    location: string(d.location),
    cv: string(d.cv),
    fit: string(d.fit),
    gap: string(d.gap),
    url: safeUrl(d.url),
    source: string(d.source),
    portfolio: flag(d.portfolio),
    checkDuplicate: flag(d.checkDuplicate),
  };
}
export function decodeApplication(id: string, value: unknown): Application {
  const d = object(value);
  if (d.links !== undefined && !Array.isArray(d.links))
    throw Error('Invalid links');
  return {
    id,
    company: string(d.company),
    role: optional(d.role),
    track: track(d.track ?? 'unknown'),
    status: state(d.status),
    origin: optional(d.origin),
    date: nullable(d.date),
    resume: nullable(d.resume),
    summary: optional(d.summary),
    salary: optional(d.salary),
    links: ((d.links as unknown[]) ?? []).map((link) => {
      const entry = object(link);
      return [string(entry.label), safeUrl(entry.url)] as const;
    }),
  };
}
export function decodeResume(id: string, value: unknown): Resume {
  const d = object(value);
  return { id, file: string(d.file), libraryId: string(d.libraryId) };
}
export function decodeStatus(key: string, value: unknown): Status {
  const d = object(value);
  const availability = key.startsWith('availability:');
  if (availability && d.state !== 'open' && d.state !== 'closed')
    throw Error('Invalid availability');
  const allowed = key.startsWith('history:')
    ? states.filter((s) => !['open', 'submitted', 'confirmed'].includes(s))
    : ['submitted', 'confirmed'];
  if (!availability && !allowed.includes(string(d.state)))
    throw Error('Invalid status');
  return {
    state: d.state as Status['state'],
    ...(d.resume === undefined ? {} : { resume: string(d.resume) }),
  };
}
function optionalScanDate(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? value
    : undefined;
}
function optionalCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}
export function decodeMetadata(
  value: unknown,
): Pick<Board, 'ownerEmail' | 'jobsScanAt' | 'jobsAdded'> {
  const d = object(value);
  if (d.schemaVersion !== 2) throw Error('Unsupported schema');
  const jobsScanAt = optionalScanDate(d.jobsScanAt);
  const jobsAdded = optionalCount(d.jobsAdded);
  return {
    ownerEmail: string(d.ownerEmail),
    ...(jobsScanAt === undefined ? {} : { jobsScanAt }),
    ...(jobsScanAt === undefined || jobsAdded === undefined
      ? {}
      : { jobsAdded }),
  };
}

export function decodeJobScanReport(
  value: unknown,
): Pick<Board, 'jobsScanAt' | 'jobsAdded' | 'jobScanCoverage'> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const d = value as Record<string, unknown>;
  const jobsScanAt = optionalScanDate(d.jobsScanAt);
  const jobsAdded = optionalCount(d.jobsAdded);
  const checked = optionalCount(d.feedsChecked);
  const total = optionalCount(d.feedsTotal);
  const errors = optionalCount(d.errors);
  const uncovered = optionalCount(d.uncovered);
  if (
    jobsScanAt === undefined ||
    jobsAdded === undefined ||
    checked === undefined ||
    total === undefined ||
    errors === undefined ||
    uncovered === undefined ||
    checked > total
  )
    return undefined;
  return {
    jobsScanAt,
    jobsAdded,
    jobScanCoverage: { checked, total, errors, uncovered },
  };
}
