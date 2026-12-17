import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_CAUSES = 5;

function errorName(error: Error): string {
  return error.name === 'Error' ? '' : `${error.name}: `;
}

/** First stack frame in the gateway's own code, as file:line relative to the working directory. */
export function appLocation(error: Error): string | undefined {
  for (const line of (error.stack ?? '').split('\n').slice(1)) {
    const match = /(?:^at |\()((?:file:\/\/)?\/[^()\s]+?):(\d+):\d+\)?$/.exec(line.trim());
    if (match === null || match[1]!.includes('/node_modules/')) continue;
    const file = match[1]!.startsWith('file://') ? fileURLToPath(match[1]!) : match[1]!;
    return `${relative(process.cwd(), file)}:${match[2]}`;
  }
  return undefined;
}

/** One line: message, causes and the place in the gateway's code where it was thrown. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return `Non-error thrown: ${String(error)}`;
  const parts = [`${errorName(error)}${error.message}`];
  let cause: unknown = error.cause;
  for (let i = 0; cause !== undefined && i < MAX_CAUSES; i++) {
    parts.push(`caused by ${cause instanceof Error ? `${errorName(cause)}${cause.message}` : String(cause)}`);
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  const location = appLocation(error);
  if (location !== undefined) parts.push(`at ${location}`);
  return parts.join('; ');
}
