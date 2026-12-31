import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/index.js';

const unpdfMocks = vi.hoisted(() => ({
  getDocumentProxy: vi.fn(),
  getMeta: vi.fn(),
  extractText: vi.fn(),
}));

vi.mock('unpdf', () => unpdfMocks);

import { extractResumePdfText } from './pdf.js';

describe('extractResumePdfText post-open error handling', () => {
  let tempDir: string;
  let pdfPath: string;
  const pdfBytes = Buffer.from('%PDF-1.4\nstub-bytes');

  beforeEach(async () => {
    vi.clearAllMocks();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shortlist-pdf-unit-'));
    pdfPath = path.join(tempDir, 'sample.pdf');
    await fs.writeFile(pdfPath, pdfBytes);
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('maps getMeta parse failures to 422 and destroys the loading task', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    unpdfMocks.getDocumentProxy.mockResolvedValue({ numPages: 1, loadingTask: { destroy } });
    unpdfMocks.getMeta.mockRejectedValue(new Error('corrupt xref stream'));

    await expect(
      extractResumePdfText(pdfPath, pdfBytes, { maxResumePages: 10 }),
    ).rejects.toMatchObject({
      name: 'AppError',
      status: 422,
      code: 'UNPROCESSABLE_ENTITY',
      message: 'Could not parse PDF file. Upload a valid text-based PDF.',
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('maps lazy PasswordException from extractText to 422 encrypted message', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    unpdfMocks.getDocumentProxy.mockResolvedValue({ numPages: 1, loadingTask: { destroy } });
    unpdfMocks.getMeta.mockResolvedValue({ info: {} });
    const passwordErr = Object.assign(new Error('No password given'), {
      name: 'PasswordException',
    });
    unpdfMocks.extractText.mockRejectedValue(passwordErr);

    await expect(
      extractResumePdfText(pdfPath, pdfBytes, { maxResumePages: 10 }),
    ).rejects.toMatchObject({
      name: 'AppError',
      status: 422,
      code: 'UNPROCESSABLE_ENTITY',
      message:
        'Encrypted or password-protected PDFs are not supported. Upload an unencrypted text-based PDF.',
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('logs destroy failures without masking a 422 parse error', async () => {
    const destroyErr = new Error('destroy failed');
    const destroy = vi.fn().mockRejectedValue(destroyErr);
    const warn = vi.fn();
    unpdfMocks.getDocumentProxy.mockResolvedValue({ numPages: 1, loadingTask: { destroy } });
    unpdfMocks.getMeta.mockResolvedValue({ info: {} });
    unpdfMocks.extractText.mockRejectedValue(new Error('bad font cmap'));

    let caught: unknown;
    try {
      await extractResumePdfText(pdfPath, pdfBytes, { maxResumePages: 10, logger: { warn } });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).status).toBe(422);
    expect((caught as AppError).code).toBe('UNPROCESSABLE_ENTITY');
    expect(warn).toHaveBeenCalledWith('Failed to destroy PDF loading task', { error: destroyErr });
  });

  it('logs destroy failures without turning valid extraction into a 500', async () => {
    const destroyErr = new Error('destroy failed');
    const destroy = vi.fn().mockRejectedValue(destroyErr);
    const warn = vi.fn();
    const body = 'Experienced backend engineer building TypeScript and PostgreSQL APIs. '.repeat(5);
    unpdfMocks.getDocumentProxy.mockResolvedValue({ numPages: 1, loadingTask: { destroy } });
    unpdfMocks.getMeta.mockResolvedValue({ info: {} });
    unpdfMocks.extractText.mockResolvedValue({ text: body });

    const extracted = await extractResumePdfText(pdfPath, pdfBytes, {
      maxResumePages: 10,
      logger: { warn },
    });
    expect(extracted).toBe(body.trim());
    expect(warn).toHaveBeenCalledWith('Failed to destroy PDF loading task', { error: destroyErr });
  });
});
