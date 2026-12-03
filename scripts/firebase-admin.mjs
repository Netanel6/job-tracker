// Administrative tooling only; never imported by the web application.
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const database = 'projects/netanel-job-tracker/databases/(default)';
export const boardPath = database + '/documents/boards/career';
export function encode(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number')
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  if (Array.isArray(value))
    return { arrayValue: { values: value.map(encode) } };
  if (typeof value === 'object') return { mapValue: { fields: fields(value) } };
  throw Error('Unsupported Firestore value');
}
export const fields = (value) =>
  Object.fromEntries(
    Object.entries(value).map(([key, value]) => [key, encode(value)]),
  );
export function decode(value) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decode);
  if ('mapValue' in value) return unpack(value.mapValue.fields ?? {});
  throw Error('Unsupported Firestore field');
}
export const unpack = (value) =>
  Object.fromEntries(
    Object.entries(value).map(([key, value]) => [key, decode(value)]),
  );
export async function adminClient() {
  const binary = execFileSync('which', ['firebase'], {
    encoding: 'utf8',
  }).trim();
  const require = createRequire(realpathSync(binary));
  const auth = require('../auth.js');
  const account = auth.getGlobalDefaultAccount();
  if (!account) throw Error('Firebase CLI login required');
  const token = await auth.getAccessToken(account.tokens.refresh_token, [
    'https://www.googleapis.com/auth/cloud-platform',
  ]);
  return async function request(path, init = {}) {
    const response = await fetch(
      'https://firestore.googleapis.com/v1/' + path,
      {
        ...init,
        headers: {
          Authorization: 'Bearer ' + token.access_token,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok)
      throw Error(
        'Firestore ' + response.status + ' for ' + path.split('?')[0],
      );
    return response.json();
  };
}
export async function list(request, path) {
  const docs = [];
  let pageToken;
  do {
    const result = await request(
      path +
        '?pageSize=100' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''),
    );
    docs.push(...(result.documents ?? []));
    pageToken = result.nextPageToken;
  } while (pageToken);
  return docs;
}
