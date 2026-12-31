import { isDemo } from '../../app/mode.js';
import type { PreferencesDto, ResumeDto } from '@shortlist/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, EyeOff, FileText, Pencil, Trash2, Upload } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { formatIsoDateInTimeZone, useOwnerTz } from '../../app/owner-tz.js';
import { Modal } from '../../components/ui/Modal.js';

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatMaxResumeBytes(bytes: number): string {
  const megabytes = 1024 * 1024;
  return bytes % megabytes === 0 ? `${bytes / megabytes} MB` : formatBytes(bytes);
}

function getLimitsErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    const message = error.message.trim();
    return message ? `Could not load resume limits: ${message}` : 'Could not load resume limits.';
  }
  if (error instanceof TypeError) {
    return 'Could not load resume limits. You appear to be offline or the server is unreachable.';
  }
  return 'Could not load resume limits.';
}

type DeleteModalProps = {
  resume: ResumeDto;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

function DeleteResumeModal({ resume, deleting, onCancel, onConfirm }: DeleteModalProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      isOpen
      labelledBy="delete-resume-title"
      busy={deleting}
      initialFocusRef={cancelRef}
      onClose={onCancel}
      className="max-w-[420px] p-6"
    >
      <h3 id="delete-resume-title" className="text-section-title font-semibold text-ink">
        Delete resume?
      </h3>
      <p className="mt-2 text-body text-ink-secondary">
        Delete <span className="font-medium text-ink">{resume.label}</span> and remove its stored
        PDF from disk? Historical score and application label snapshots will be preserved.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          ref={cancelRef}
          type="button"
          disabled={deleting}
          onClick={onCancel}
          className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-dense font-medium text-ink hover:bg-surface-subtle disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={onConfirm}
          className="rounded-md bg-danger px-3 py-1.5 text-dense font-medium text-surface hover:opacity-90 disabled:opacity-60"
        >
          {deleting ? 'Deleting…' : 'Delete resume'}
        </button>
      </div>
    </Modal>
  );
}

export function ResumesSection() {
  const ownerTz = useOwnerTz();
  const queryClient = useQueryClient();
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'scrubbed' | 'extracted'>('scrubbed');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<ResumeDto | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const resumesQuery = useQuery({
    queryKey: ['resumes'],
    queryFn: () => apiRequest<ResumeDto[]>('/api/resumes'),
  });

  const preferencesQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: () => apiRequest<PreferencesDto>('/api/preferences'),
  });

  const resumes = resumesQuery.data ?? [];
  const resumeLimits = preferencesQuery.data?.resumeLimits ?? null;
  const maxResumes = resumeLimits?.maxResumes ?? null;
  const limitsError =
    preferencesQuery.isError || (!preferencesQuery.isLoading && resumeLimits === null);
  const atLimit = maxResumes !== null && resumes.length >= maxResumes;
  const uploadDisabled = uploading || maxResumes === null || atLimit;
  const uploadDisabledReason =
    atLimit && maxResumes !== null
      ? `Maximum of ${maxResumes} resumes reached. Delete or replace an existing resume to make changes.`
      : maxResumes === null && limitsError
        ? 'Uploads are disabled until resume limits can be loaded.'
        : maxResumes === null && preferencesQuery.isLoading
          ? 'Loading resume limits… Uploads will be enabled once loaded.'
          : null;

  async function invalidateResumeDependents() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['resumes'] }),
      queryClient.invalidateQueries({ queryKey: ['jobs'] }),
      queryClient.invalidateQueries({ queryKey: ['summary'] }),
    ]);
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError(null);

    if (maxResumes === null) {
      setUploadError(
        limitsError
          ? 'Cannot upload right now because resume limits could not be loaded. Use Retry above and try again.'
          : 'Cannot upload yet while resume limits are loading. Try again in a moment.',
      );
      return;
    }
    if (atLimit) {
      setUploadError(
        `Maximum of ${maxResumes} resumes reached. Delete or replace an existing resume before uploading another.`,
      );
      return;
    }
    if (!uploadLabel.trim()) {
      setUploadError('Enter a label for this resume.');
      return;
    }
    if (!uploadFile) {
      setUploadError('Select a PDF file to upload.');
      return;
    }

    const formData = new FormData();
    formData.append('label', uploadLabel.trim());
    formData.append('file', uploadFile);

    setUploading(true);
    try {
      const created = await apiRequest<ResumeDto>('/api/resumes', {
        method: 'POST',
        body: formData,
      });
      setUploadLabel('');
      setUploadFile(null);
      if (uploadInputRef.current) {
        uploadInputRef.current.value = '';
      }
      setPreviewId(created.id);
      setPreviewMode('scrubbed');
      await invalidateResumeDependents();
    } catch (error) {
      setUploadError(
        error instanceof ApiClientError
          ? error.message
          : 'Upload failed. Confirm the file is a readable PDF and try again.',
      );
    } finally {
      setUploading(false);
    }
  }

  function startEdit(resume: ResumeDto) {
    setEditingId(resume.id);
    setEditLabel(resume.label);
    setEditFile(null);
    setEditError(null);
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>, resumeId: string) {
    event.preventDefault();
    setEditError(null);

    if (!editLabel.trim()) {
      setEditError('Label is required.');
      return;
    }

    setSavingEdit(true);
    try {
      if (editFile) {
        const formData = new FormData();
        formData.append('label', editLabel.trim());
        formData.append('file', editFile);
        await apiRequest<ResumeDto>(`/api/resumes/${encodeURIComponent(resumeId)}`, {
          method: 'PUT',
          body: formData,
        });
      } else {
        await apiRequest<ResumeDto>(`/api/resumes/${encodeURIComponent(resumeId)}`, {
          method: 'PUT',
          body: { label: editLabel.trim() },
        });
      }
      setEditingId(null);
      setEditFile(null);
      await invalidateResumeDependents();
    } catch (error) {
      setEditError(
        error instanceof ApiClientError ? error.message : 'Could not save resume changes.',
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) {
      return;
    }
    setDeleteError(null);
    setDeleting(true);
    try {
      await apiRequest<void>(`/api/resumes/${encodeURIComponent(pendingDelete.id)}`, {
        method: 'DELETE',
      });
      if (previewId === pendingDelete.id) {
        setPreviewId(null);
      }
      if (editingId === pendingDelete.id) {
        setEditingId(null);
      }
      setPendingDelete(null);
      await invalidateResumeDependents();
    } catch (error) {
      setDeleteError(error instanceof ApiClientError ? error.message : 'Could not delete resume.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      aria-labelledby="resumes-heading"
      className="rounded-lg border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="resumes-heading" className="text-section-title font-semibold text-ink">
            Resumes
          </h2>
          <p className="mt-1 text-dense text-ink-secondary">
            {isDemo
              ? 'Preview the text behind the sample recommendations. Uploads and downloads are off in the demo.'
              : resumeLimits
                ? `Upload up to ${resumeLimits.maxResumes} text-based PDFs (${formatMaxResumeBytes(resumeLimits.maxResumeBytes)}, ${resumeLimits.maxResumePages} ${resumeLimits.maxResumePages === 1 ? 'page' : 'pages'} max). Contact info is redacted and text is capped at ${resumeLimits.maxResumeChars.toLocaleString()} characters before scoring.`
                : 'Upload text-based PDFs. Contact info is redacted before scoring.'}
          </p>
        </div>
        <span className="rounded-sm bg-surface-subtle px-2 py-0.5 font-mono text-label text-ink-secondary tabular-nums">
          {resumes.length} / {maxResumes ?? '—'}
        </span>
      </div>

      {limitsError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger"
        >
          <p className="whitespace-pre-wrap">{getLimitsErrorMessage(preferencesQuery.error)}</p>
          <button
            type="button"
            onClick={() => void preferencesQuery.refetch()}
            className="rounded-md border border-danger/40 bg-surface px-2.5 py-1 text-label font-medium text-danger hover:bg-danger-tint"
          >
            Retry
          </button>
        </div>
      ) : null}

      {deleteError ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
        >
          {deleteError}
        </div>
      ) : null}

      {!isDemo ? (
        <form
          onSubmit={handleUpload}
          className="mt-5 rounded-md border border-border bg-surface-subtle p-4"
          noValidate
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label
                htmlFor="resume-upload-label"
                className="block text-label font-medium text-ink"
              >
                Resume label
              </label>
              <input
                id="resume-upload-label"
                type="text"
                maxLength={120}
                placeholder="e.g. Backend Engineer"
                value={uploadLabel}
                disabled={uploadDisabled}
                onChange={(event) => setUploadLabel(event.target.value)}
                className="mt-1 block h-8 w-full rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink disabled:bg-surface-muted"
              />
            </div>

            <div>
              <label htmlFor="resume-upload-file" className="block text-label font-medium text-ink">
                PDF file
              </label>
              <input
                ref={uploadInputRef}
                id="resume-upload-file"
                type="file"
                accept="application/pdf,.pdf"
                disabled={uploadDisabled}
                onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
                className="mt-1 block h-8 w-full rounded-md border border-border-strong bg-surface px-2 py-1 text-dense text-ink file:mr-2 file:rounded-sm file:border-0 file:bg-surface-subtle file:px-2 file:py-0.5 file:text-label file:font-medium file:text-ink disabled:bg-surface-muted"
              />
            </div>

            <button
              type="submit"
              disabled={uploadDisabled}
              aria-describedby={uploadDisabledReason ? 'resume-upload-status' : undefined}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-dense font-medium text-surface transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {uploading ? 'Uploading…' : 'Upload PDF'}
            </button>
          </div>

          {uploadDisabledReason ? (
            <p id="resume-upload-status" className="mt-2 text-label text-ink-secondary">
              {uploadDisabledReason}
            </p>
          ) : null}

          {uploadError ? (
            <div
              role="alert"
              className="mt-3 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
            >
              {uploadError}
            </div>
          ) : null}
        </form>
      ) : null}

      <div className="mt-5">
        {resumesQuery.isLoading ? (
          <div className="space-y-2" aria-label="Loading resumes">
            <div className="h-14 animate-pulse rounded-md bg-surface-subtle" />
            <div className="h-14 animate-pulse rounded-md bg-surface-subtle" />
          </div>
        ) : resumesQuery.isError ? (
          <div
            role="alert"
            className="rounded-md border border-danger bg-danger-tint px-3 py-3 text-dense text-danger"
          >
            <p className="whitespace-pre-wrap">Could not load resumes.</p>
            <button
              type="button"
              onClick={() => void resumesQuery.refetch()}
              className="mt-2 rounded-md border border-danger/40 bg-surface px-2.5 py-1 text-label font-medium text-danger hover:bg-danger-tint"
            >
              Retry
            </button>
          </div>
        ) : resumes.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface px-6 py-10 text-center">
            <p className="mx-auto max-w-[420px] text-body text-ink-secondary">
              No resumes uploaded yet. Upload at least one text-based PDF to enable match scoring.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {resumes.map((resume) => {
              const isPreviewOpen = previewId === resume.id;
              const isEditing = editingId === resume.id;

              return (
                <li key={resume.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                        <span className="truncate text-body font-medium text-ink">
                          {resume.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-label text-ink-secondary tabular-nums">
                        {resume.originalFilename} · {formatBytes(resume.byteSize)} · Updated{' '}
                        {formatIsoDateInTimeZone(resume.updatedAt, ownerTz)} ·{' '}
                        {resume.scrubbedText.length} {isDemo ? 'preview characters' : 'chars sent'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (isPreviewOpen) {
                            setPreviewId(null);
                          } else {
                            setPreviewId(resume.id);
                            setPreviewMode('scrubbed');
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-label font-medium text-ink hover:bg-surface-subtle"
                      >
                        {isPreviewOpen ? (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {isPreviewOpen ? 'Hide preview' : 'Preview'}
                      </button>

                      {!isDemo ? (
                        <>
                          <a
                            href={`/api/resumes/${encodeURIComponent(resume.id)}/file`}
                            download
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-label font-medium text-ink hover:bg-surface-subtle"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            Download
                          </a>

                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingId(null) : startEdit(resume))}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-label font-medium text-ink hover:bg-surface-subtle"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(resume);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-label font-medium text-danger hover:bg-danger-tint"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {!isDemo && isEditing ? (
                    <form
                      onSubmit={(event) => void handleEditSubmit(event, resume.id)}
                      className="mt-3 rounded-md border border-border bg-surface-subtle p-3"
                      noValidate
                    >
                      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div>
                          <label
                            htmlFor={`edit-label-${resume.id}`}
                            className="block text-label font-medium text-ink"
                          >
                            Label
                          </label>
                          <input
                            id={`edit-label-${resume.id}`}
                            type="text"
                            maxLength={120}
                            value={editLabel}
                            onChange={(event) => setEditLabel(event.target.value)}
                            className="mt-1 block h-8 w-full rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-file-${resume.id}`}
                            className="block text-label font-medium text-ink"
                          >
                            Replace PDF (optional)
                          </label>
                          <input
                            id={`edit-file-${resume.id}`}
                            type="file"
                            accept="application/pdf,.pdf"
                            onChange={(event) => setEditFile(event.target.files?.[0] ?? null)}
                            className="mt-1 block h-8 w-full rounded-md border border-border-strong bg-surface px-2 py-1 text-dense text-ink file:mr-2 file:rounded-sm file:border-0 file:bg-surface-subtle file:px-2 file:py-0.5 file:text-label file:font-medium file:text-ink"
                          />
                        </div>

                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="h-8 rounded-md border border-border-strong bg-surface px-2.5 text-label font-medium text-ink hover:bg-surface-subtle"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="h-8 rounded-md bg-accent px-3 text-label font-medium text-surface hover:bg-accent-hover disabled:opacity-60"
                          >
                            {savingEdit ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 text-label text-ink-secondary">
                        Replacing the PDF clears live links from prior recommendations while keeping
                        historical label snapshots.
                      </p>
                      {editError ? (
                        <p role="alert" className="mt-2 text-label text-danger whitespace-pre-wrap">
                          {editError}
                        </p>
                      ) : null}
                    </form>
                  ) : null}

                  {isPreviewOpen ? (
                    <div className="mt-3 rounded-md border border-border bg-surface-subtle p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-label font-medium text-ink">
                          {previewMode === 'scrubbed'
                            ? isDemo
                              ? 'Contact-info-redacted preview'
                              : 'Contact-info-redacted preview (sent to scoring with closing tags escaped)'
                            : 'Raw extracted PDF text'}
                        </p>
                        <div className="flex rounded-md border border-border bg-surface p-0.5">
                          <button
                            type="button"
                            onClick={() => setPreviewMode('scrubbed')}
                            className={`rounded-sm px-2 py-0.5 text-label font-medium ${
                              previewMode === 'scrubbed'
                                ? 'bg-accent-tint text-accent'
                                : 'text-ink-secondary hover:text-ink'
                            }`}
                          >
                            Redacted
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewMode('extracted')}
                            className={`rounded-sm px-2 py-0.5 text-label font-medium ${
                              previewMode === 'extracted'
                                ? 'bg-accent-tint text-accent'
                                : 'text-ink-secondary hover:text-ink'
                            }`}
                          >
                            Extracted
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-label text-ink-secondary">
                        Automated contact-info redaction strips emails, phone numbers, and common
                        URLs — it is not full PII anonymization.
                      </p>
                      <pre
                        role="region"
                        aria-label="Resume text preview"
                        className="mt-2 max-h-72 max-w-[68ch] overflow-auto rounded-md border border-border bg-surface p-3 font-mono text-label text-ink whitespace-pre-wrap break-words"
                      >
                        {previewMode === 'scrubbed' ? resume.scrubbedText : resume.extractedText}
                      </pre>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!isDemo && pendingDelete ? (
        <DeleteResumeModal
          resume={pendingDelete}
          deleting={deleting}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </section>
  );
}
