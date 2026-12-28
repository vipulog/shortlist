import { AppError } from '../../core/index.js';

const TRACKING_PARAMS = new Set([
  'ref',
  'src',
  'fbclid',
  'gclid',
  'gh_src',
  'lever-source',
  'lever-via',
  'trk',
]);

function invalidUrlError(message: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, {
    canonicalUrl: [message],
  });
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}

/**
 * Canonicalizes a non-empty HTTP(S) URL for deterministic job deduplication.
 * Throws AppError(400, 'VALIDATION_ERROR') on malformed or non-HTTP(S) inputs.
 */
export function canonicalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw invalidUrlError('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw invalidUrlError('URL must use http or https scheme');
  }

  if (parsed.hostname.startsWith('www.')) {
    parsed.hostname = parsed.hostname.slice(4);
  }

  parsed.hash = '';

  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  }

  const kept: Array<[string, string]> = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    if (!isTrackingParam(key)) {
      kept.push([key, value]);
    }
  }
  kept.sort(([keyA, valA], [keyB, valB]) => {
    if (keyA !== keyB) {
      return keyA < keyB ? -1 : 1;
    }
    if (valA !== valB) {
      return valA < valB ? -1 : 1;
    }
    return 0;
  });

  const sortedParams = new URLSearchParams();
  for (const [key, value] of kept) {
    sortedParams.append(key, value);
  }
  const search = sortedParams.toString();
  parsed.search = search ? `?${search}` : '';

  return parsed.toString();
}

/**
 * Normalizes optional/manual URLs, treating empty strings, whitespace, null, and undefined as null.
 */
export function canonicalizeOptionalUrl(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  return canonicalizeUrl(trimmed);
}
