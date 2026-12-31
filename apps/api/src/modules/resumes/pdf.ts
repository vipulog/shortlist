import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import { AppError, hasPdfMagicBytes, type Logger } from '../../core/index.js';

export const MIN_RESUME_NON_WS_CHARS = 200;

function isPasswordOrEncryptionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  return name === 'PasswordException' || /password|encrypted/i.test(message);
}

function toPdfParseError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (isPasswordOrEncryptionError(error)) {
    return new AppError(
      422,
      'UNPROCESSABLE_ENTITY',
      'Encrypted or password-protected PDFs are not supported. Upload an unencrypted text-based PDF.',
    );
  }
  return new AppError(
    422,
    'UNPROCESSABLE_ENTITY',
    'Could not parse PDF file. Upload a valid text-based PDF.',
  );
}

export async function readFileBytesNoFollow(filePath: string): Promise<Buffer> {
  const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function extractResumePdfText(
  filePath: string,
  bytes: Buffer | undefined,
  options: { maxResumePages: number; logger?: Pick<Logger, 'warn'> },
): Promise<string> {
  const validMagic = await hasPdfMagicBytes(filePath);
  if (!validMagic) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Uploaded file must be a valid PDF (%PDF-)');
  }

  const rawBytes = bytes ?? (await readFileBytesNoFollow(filePath));
  // Copy bytes before passing to PDF.js so caller buffers are never detached or mutated.
  const copy = Uint8Array.from(rawBytes);

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(copy);
  } catch (error) {
    throw toPdfParseError(error);
  }

  try {
    const meta = await getMeta(pdf);
    if (meta.info.EncryptFilterName) {
      throw new AppError(
        422,
        'UNPROCESSABLE_ENTITY',
        'Encrypted PDFs are not supported. Upload an unencrypted text-based PDF.',
      );
    }

    if (pdf.numPages > options.maxResumePages) {
      throw new AppError(
        422,
        'UNPROCESSABLE_ENTITY',
        `Resume PDF exceeds the ${options.maxResumePages}-page limit (got ${pdf.numPages} pages).`,
      );
    }

    const { text } = await extractText(pdf, { mergePages: true });
    const cleaned = text.replaceAll('\0', '').trim();
    const nonWhitespaceChars = cleaned.replace(/\s+/g, '').length;
    if (nonWhitespaceChars < MIN_RESUME_NON_WS_CHARS) {
      throw new AppError(
        422,
        'UNPROCESSABLE_ENTITY',
        `This PDF contains fewer than ${MIN_RESUME_NON_WS_CHARS} readable characters and likely has poor ATS support (for example, a scanned image PDF). Export a text-based PDF and try again.`,
      );
    }

    return cleaned;
  } catch (error) {
    throw toPdfParseError(error);
  } finally {
    try {
      await pdf.loadingTask.destroy();
    } catch (destroyError) {
      options.logger?.warn('Failed to destroy PDF loading task', { error: destroyError });
    }
  }
}
