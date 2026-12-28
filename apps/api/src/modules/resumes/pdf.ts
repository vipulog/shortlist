import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import { AppError, hasPdfMagicBytes } from '../../core/index.js';

export const MAX_RESUME_PAGES = 10;
export const MIN_RESUME_NON_WS_CHARS = 200;

function isPasswordOrEncryptionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  return name === 'PasswordException' || /password|encrypted/i.test(message);
}

export async function readFileBytesNoFollow(filePath: string): Promise<Buffer> {
  const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function extractResumePdfText(filePath: string, bytes?: Buffer): Promise<string> {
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
    if (isPasswordOrEncryptionError(error)) {
      throw new AppError(
        422,
        'UNPROCESSABLE_ENTITY',
        'Encrypted or password-protected PDFs are not supported. Upload an unencrypted text-based PDF.',
      );
    }
    throw new AppError(
      422,
      'UNPROCESSABLE_ENTITY',
      'Could not parse PDF file. Upload a valid text-based PDF.',
    );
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

    if (pdf.numPages > MAX_RESUME_PAGES) {
      throw new AppError(
        422,
        'UNPROCESSABLE_ENTITY',
        `Resume PDF exceeds the ${MAX_RESUME_PAGES}-page limit (got ${pdf.numPages} pages).`,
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
  } finally {
    await pdf.loadingTask.destroy();
  }
}
