export type LogLevel = 'info' | 'warn' | 'error';

export type LogMeta = {
  requestId?: string;
  runId?: string;
  [key: string]: unknown;
};

export type Logger = {
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
  error(message: string, meta?: LogMeta): void;
  redact(input: string): string;
};

export function redactSecrets(input: string, secrets: readonly string[] = []): string {
  let result = input;
  for (const secret of secrets) {
    if (secret.length >= 4) {
      result = result.split(secret).join('[REDACTED]');
    }
  }
  result = result.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
  result = result.replace(/((?:api[_-]?key|password|token)=)[^\s&]+/gi, '$1[REDACTED]');
  return result;
}

function sanitizeValue(value: unknown, secrets: readonly string[]): unknown {
  if (typeof value === 'string') {
    return redactSecrets(value, secrets);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSecrets(value.message, secrets),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, secrets));
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (/^(authorization|cookie|set-cookie|password|api[_-]?key|token)$/i.test(key)) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = sanitizeValue(entry, secrets);
      }
    }
    return output;
  }
  return value;
}

export function createLogger(secrets: readonly string[] = []): Logger {
  function emit(level: LogLevel, message: string, meta?: LogMeta): void {
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      message: redactSecrets(message, secrets),
    };
    if (meta) {
      const sanitized = sanitizeValue(meta, secrets);
      if (sanitized && typeof sanitized === 'object') {
        Object.assign(record, sanitized);
      }
    }
    const line = `${JSON.stringify(record)}\n`;
    if (level === 'error') {
      process.stderr.write(line);
    } else {
      process.stdout.write(line);
    }
  }

  return {
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
    redact: (input) => redactSecrets(input, secrets),
  };
}
