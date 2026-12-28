import { describe, expect, it } from 'vitest';
import { AppError } from '../../core/index.js';
import { canonicalizeOptionalUrl, canonicalizeUrl } from './canonicalize.js';
import { findExcludedTitleWord, isTitleExcluded } from './exclusions.js';

describe('canonicalizeUrl', () => {
  it('lowercases scheme and host, drops default ports, strips www. and fragments', () => {
    expect(canonicalizeUrl('HTTPS://WWW.Example.COM:443/Jobs/Backend#section')).toBe(
      'https://example.com/Jobs/Backend',
    );
    expect(canonicalizeUrl('HTTP://www.example.com:80/Careers/Role/#top')).toBe(
      'http://example.com/Careers/Role',
    );
  });

  it('preserves non-default ports and root trailing slash', () => {
    expect(canonicalizeUrl('https://jobs.example.com:8443/')).toBe(
      'https://jobs.example.com:8443/',
    );
    expect(canonicalizeUrl('https://jobs.example.com///')).toBe('https://jobs.example.com/');
  });

  it('preserves path case and drops non-root trailing slashes', () => {
    expect(canonicalizeUrl('https://boards.greenhouse.io/AcmeCorp/Jobs/12345/')).toBe(
      'https://boards.greenhouse.io/AcmeCorp/Jobs/12345',
    );
  });

  it('strips tracking parameters, preserves job identifiers, and sorts remaining params', () => {
    const raw =
      'https://www.company.com/careers?utm_source=linkedin&utm_medium=cpc&ref=feed&src=board&fbclid=1&gclid=2&gh_src=3&lever-source=4&lever-via=5&trk=6&jobId=99&gh_jid=42&jk=abc&team=core';
    expect(canonicalizeUrl(raw)).toBe(
      'https://company.com/careers?gh_jid=42&jk=abc&jobId=99&team=core',
    );
  });

  it('rejects malformed and non-http(s) URLs with VALIDATION_ERROR', () => {
    for (const invalid of [
      'javascript:alert(1)',
      'ftp://example.com/job/1',
      'data:text/html,hello',
      'not-a-url',
    ]) {
      let caught: unknown;
      try {
        canonicalizeUrl(invalid);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(400);
      expect((caught as AppError).code).toBe('VALIDATION_ERROR');
    }
  });

  it('normalizes empty, whitespace, null, and undefined optional URLs to null', () => {
    expect(canonicalizeOptionalUrl(undefined)).toBeNull();
    expect(canonicalizeOptionalUrl(null)).toBeNull();
    expect(canonicalizeOptionalUrl('')).toBeNull();
    expect(canonicalizeOptionalUrl('   \t ')).toBeNull();
    expect(canonicalizeOptionalUrl('  https://www.example.com/jobs/1/ ')).toBe(
      'https://example.com/jobs/1',
    );
  });
});

describe('exclusions', () => {
  it('matches excluded words on whole-word boundaries case-insensitively', () => {
    expect(findExcludedTitleWord('Software Engineer Intern', ['intern'])).toBe('intern');
    expect(findExcludedTitleWord('Software Engineer (INTERN)', ['intern'])).toBe('intern');
    expect(findExcludedTitleWord('QA Automation Engineer', ['qa'])).toBe('qa');
    expect(isTitleExcluded('Senior Frontend Architect', ['senior frontend'])).toBe(true);
  });

  it('does not drop partial substring matches or blank excluded entries', () => {
    expect(findExcludedTitleWord('Internal Tools Engineer', ['intern'])).toBeNull();
    expect(findExcludedTitleWord('International Product Manager', ['intern'])).toBeNull();
    expect(findExcludedTitleWord('Aquatics Software Lead', ['qa'])).toBeNull();
    expect(isTitleExcluded('Backend Engineer', ['', '   '])).toBe(false);
  });

  it('handles punctuation-bearing terms safely', () => {
    expect(findExcludedTitleWord('Embedded C++ Developer', ['c++'])).toBe('c++');
    expect(findExcludedTitleWord('Sr. Account Executive', ['sr.'])).toBe('sr.');
  });
});
