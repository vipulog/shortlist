import { apiErrorEnvelopeSchema, type ErrorCode } from '@shortlist/contracts';

const NO_REDIRECT_PATHS = new Set(['/api/auth/me', '/api/auth/status', '/api/auth/login']);

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fieldErrors: Record<string, string[]> | undefined;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
  onUnauthorized?: () => void;
};

function defaultUnauthorizedRedirect(): void {
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    window.location.assign('/login');
  }
}

function getPathname(path: string): string {
  const qIndex = path.indexOf('?');
  return qIndex >= 0 ? path.slice(0, qIndex) : path;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  // Keep the literal Vite check here so the owner build omits the demo chunk.
  if (import.meta.env.MODE === 'demo') {
    const { demoRequest } = await import('../demo/request.js');
    return demoRequest(path, options) as T;
  }

  const { body, headers: initHeaders, onUnauthorized, ...rest } = options;
  const headers = new Headers(initHeaders);
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  let serializedBody: BodyInit | undefined;
  if (isFormData) {
    // Let the browser set multipart/form-data boundary automatically.
    headers.delete('Content-Type');
    serializedBody = body;
  } else if (body !== undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    serializedBody = JSON.stringify(body);
  }

  const requestInit: RequestInit = {
    credentials: 'same-origin',
    headers,
    ...rest,
  };
  if (serializedBody !== undefined) {
    requestInit.body = serializedBody;
  }

  const response = await fetch(path, requestInit);

  if (!response.ok) {
    const pathname = getPathname(path);
    if (response.status === 401 && !NO_REDIRECT_PATHS.has(pathname)) {
      (onUnauthorized ?? defaultUnauthorizedRedirect)();
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
    const parsed = apiErrorEnvelopeSchema.safeParse(payload);
    if (parsed.success) {
      throw new ApiClientError(
        response.status,
        parsed.data.error.code,
        parsed.data.error.message,
        parsed.data.error.fieldErrors,
      );
    }
    throw new ApiClientError(
      response.status,
      response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
      response.statusText || 'Request failed',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
