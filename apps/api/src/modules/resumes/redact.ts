const EMAIL_PATTERN = /(?:mailto:)?\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi;

const SCHEME_OR_WWW_URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')\]}]+/gi;

const SOCIAL_DOMAIN_URL_PATTERN =
  /\b(?:(?:github|gitlab|linkedin|twitter|x|medium|stackoverflow|behance|dribbble|bitbucket)\.(?:com|org|net)|dev\.to|notion\.site|[A-Za-z0-9-]+\.(?:github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev))(?:\/[^\s<>"')\]}]*)?(?=$|[\s,.;:!?)\]}])/gi;

const PHONE_CANDIDATE_PATTERN =
  /(?<![A-Za-z0-9])(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(\d{2,5}\)[\s.-]?\d[\d\s.-]{4,12}\d|\d[\d\s.-]{8,18}\d)(?![A-Za-z0-9])/g;

function replaceUrlPreservingTrailingPunctuation(match: string): string {
  const trailing = match.match(/[.,;:!?]+$/)?.[0] ?? '';
  return `[url removed]${trailing}`;
}

function replacePhoneCandidate(match: string): string {
  // Skip plain comma/dot decimals or year ranges with fewer than 10 digits.
  if (match.includes(' - ')) {
    return match;
  }
  const digits = match.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return match;
  }
  // Avoid matching long date stamps like 2024-01-15 10:30 or YYYY-YYYY.
  if (/^\d{4}-\d{2}-\d{2}/.test(match) || /^\d{4}\s*[-–]\s*\d{4}/.test(match)) {
    return match;
  }
  return '[phone removed]';
}

export function redactContactInfo(text: string): string {
  return text
    .replace(EMAIL_PATTERN, '[email removed]')
    .replace(SCHEME_OR_WWW_URL_PATTERN, replaceUrlPreservingTrailingPunctuation)
    .replace(SOCIAL_DOMAIN_URL_PATTERN, replaceUrlPreservingTrailingPunctuation)
    .replace(PHONE_CANDIDATE_PATTERN, replacePhoneCandidate);
}

export function buildScrubbedText(extractedText: string, maxChars: number): string {
  return redactContactInfo(extractedText).slice(0, maxChars);
}
