import { describe, expect, it } from 'vitest';
import { buildScrubbedText, redactContactInfo } from './redact.js';

describe('resumes/redact', () => {
  it('redacts emails including mailto links', () => {
    const input = 'Contact: jane.doe+jobs@sub.example.com or mailto:recruiter@acme.io.';
    expect(redactContactInfo(input)).toBe('Contact: [email removed] or [email removed].');
  });

  it('redacts http, www, and common code/social URLs while preserving punctuation', () => {
    const input =
      'Portfolio: https://example.dev/projects, www.mysite.org/cv; github.com/janedoe and linkedin.com/in/jane-doe. Hosted on jane.vercel.app.';
    expect(redactContactInfo(input)).toBe(
      'Portfolio: [url removed], [url removed]; [url removed] and [url removed]. Hosted on [url removed].',
    );
  });

  it('redacts phone numbers across international and local formats', () => {
    const input =
      'Phone: +91 98765 43210 | +1 (415) 555-0199 | (415) 555-0199 | 415.555.0199 | 9876543210';
    expect(redactContactInfo(input)).toBe(
      'Phone: [phone removed] | [phone removed] | [phone removed] | [phone removed] | [phone removed]',
    );
  });

  it('preserves tech stack names, year ranges, and numeric counts', () => {
    const input =
      'Built Node.js, Next.js, Vue.js, and Socket.io services (2020-2024) serving 1,200,000 requests/day.';
    expect(redactContactInfo(input)).toBe(input);
  });

  it('redacts before enforcing maxChars cap', () => {
    const input = `Reach me at person@example.com ${'A'.repeat(100)}`;
    const scrubbed = buildScrubbedText(input, 40);
    expect(scrubbed).toHaveLength(40);
    expect(scrubbed.startsWith('Reach me at [email removed] ')).toBe(true);
    expect(scrubbed).not.toContain('person@example.com');
  });
});
