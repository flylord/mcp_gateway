interface ErrorLike {
  message?: unknown;
  code?: unknown;
  cause?: unknown;
}

/** Short, credential free reason for a failed upstream fetch. */
export function upstreamErrorReason(error: unknown): string {
  let current = error as ErrorLike | null | undefined;
  while (current && typeof current === 'object' && current.cause !== undefined) current = current.cause as ErrorLike;
  const text = [current?.message, current?.code].find((v): v is string => typeof v === 'string' && v !== '') ?? 'unknown error';
  return text.replace(/\/\/[^/@\s]+@/g, '//').slice(0, 255);
}
