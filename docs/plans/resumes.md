# Plan: Multi-PDF Resumes

1. Add `redact.ts` and `redact.test.ts` for email, phone, and URL/social redaction followed by `maxResumeChars` capping.
2. Add `pdf.ts` wrapping `unpdf` v3 byte-copy parsing, `pdf.loadingTask.destroy()` cleanup, encryption check, 10-page cap, and 200-char minimum.
3. Add `repo.ts`, `service.ts`, `router.ts`, and `index.ts` implementing active-run checks, `users(id=1) FOR UPDATE` cap enforcement, stage-then-swap replacement, delete-then-unlink, safe download headers, `getActiveResumes`, and `computeResumeSetHash`.
4. Add synthetic fixtures `apps/api/tests/fixtures/sample-valid.pdf` and `sample-empty.pdf` (zero PII) plus `apps/api/tests/integration/resumes.integration.test.ts`.
5. Add `apps/web/src/features/resumes/ResumesSection.tsx` and `ResumesSection.test.tsx` covering upload, label/file edit, delete confirmation modal, `422` poor-ATS display, and exact redacted text preview.
