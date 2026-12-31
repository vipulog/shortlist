# Spec: Multi-PDF Resumes

## Goal

Manage up to `maxResumes` (default 5) uploaded PDF resumes per owner with strict validation, contact-info-redacted text preview (closing XML tags escaped as `&lt;/` when embedded in the LLM prompt), safe file replacement/deletion, and authenticated downloads.

## Requirements

- **Limits & upload:** Accept `multipart/form-data` staged on disk in `DATA_DIR/tmp` (`0700`) with `fileSize: maxResumeBytes` (`5242880` bytes / 5 MB default and max, matching `resumes.byte_size` `CHECK`), `files: 1`, `fields: 5`, `fieldSize: 16384`, `parts: 6`. Reject uploads exceeding `maxResumeBytes` with `413 VALIDATION_ERROR`. Reject empty files (`<= 0` bytes), missing file on `POST`, invalid UUID `:id`, invalid label, and other upload-limit violations with `400 VALIDATION_ERROR`.
- **Active-run lock:** Reject `POST`, `PUT`, and `DELETE` with `409 CONFLICT` while any `ingest_runs` row has `status = 'running'`.
- **Validation:**
  - Verify first 5 bytes equal `%PDF-` (reject non-PDF with `400 VALIDATION_ERROR`).
  - Reject duplicate `sha256` with `409 CONFLICT` (`PUT` excludes `id <> $2`).
  - Parse PDF bytes safely and release parser resources in `finally` (logging `destroy()` failures as warnings so they never mask extraction results or `422` errors).
  - Reject unparseable/corrupt PDFs (including post-open `getMeta`/`extractText` parse and lazy encryption failures), encrypted PDFs, PDFs exceeding `MAX_RESUME_PAGES` (positive integer, default 10, checked before extraction on upload and replacement), and `< 200` non-whitespace extracted characters with `422 UNPROCESSABLE_ENTITY`.
- **Redaction & cap:** Replace emails, phone numbers, and URLs (including GitHub/social links) with `[email removed]`, `[phone removed]`, and `[url removed]`, then cap at `maxResumeChars` (6,000 default). Label honestly as contact-info redaction.
- **List (`GET /api/resumes`):** Returns `200 ResumeDto[]` including both `extractedText` and `scrubbedText`.
- **Create (`POST /api/resumes`):** Lock `users WHERE id = 1 FOR UPDATE`, enforce `COUNT(*) < maxResumes` (`409 CONFLICT` when limit is reached), move PDF to `DATA_DIR/resumes/{uuid}.pdf` (mode `0600`), unlink on DB rollback, and return `201 ResumeDto`.
- **Update (`PUT /api/resumes/:id`):** Always requires `label` (`1..120`). Supports label-only edits (multipart or JSON) and stage-then-swap PDF replacement preserving `id`; returns `200 ResumeDto` or `404 NOT_FOUND` if missing. On any file upload (including identical bytes), nulls out `job_scores.recommended_resume_id` and `applications.chosen_resume_id` referencing `id` while preserving `*_resume_label` snapshots. Unlinks old file after commit, or new file on DB failure.
- **Delete (`DELETE /api/resumes/:id`):** Hard-delete DB row first (preserving `*_resume_label` snapshots via `ON DELETE SET NULL`), then unlink file; return `404 NOT_FOUND` if missing, or `204` on success.
- **Download (`GET /api/resumes/:id/file`):** Authenticated download via `lstat` + `O_NOFOLLOW` with `Content-Type: application/pdf`, `Content-Disposition: attachment` (using an ASCII header-safe basename via `sanitizeFilename`, which also runs on upload to persist `originalFilename`: take `path.basename` of trimmed input, strip `\0`, replace `[\r\n"\\;:/]` and `[^\x20-\x7E]` characters — ASCII control chars `< 0x20` / `0x7F` and non-ASCII — with `_`, trim, fallback `resume.pdf`, cap the cleaned filename at `180` chars before appending `.pdf` if missing for up to `184` chars total), `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: sandbox`; return `404 NOT_FOUND` if the DB row or backing file (`ENOENT`) is missing (symlinks or non-regular files throw `500`).
- **Resume-set hashing:** Provide active-resume lookup and the shared deterministic resume-set hash helper (`apps/api/src/core/scoring.ts`: SHA-256 of code-unit-sorted `(id, sha256)`, excluding mutable `label`). In Settings, format resume `updatedAt` dates using `AuthMe.ownerTz` (falling back to browser locale timezone until loaded).
