import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { requestHeaders, responseHeaders } from './proxy-headers.js';
import { upstreamErrorReason } from './upstream-error.js';
import type { CredentialHeader } from './upstream-authorization.js';

export interface ProxyTarget {
  url: string;
  header: CredentialHeader | undefined;
}

export type ProxyOutcome = { kind: 'relayed'; status: number } | { kind: 'unreachable'; reason: string } | { kind: 'timeout'; reason: string } | { kind: 'credential_rejected' };

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function requestBody(req: RawBodyRequest): BodyInit | undefined {
  if (req.method !== 'POST') return undefined;
  if (req.rawBody !== undefined) return new Uint8Array(req.rawBody);
  if (req.readableEnded) return req.body === undefined ? undefined : JSON.stringify(req.body);
  return Readable.toWeb(req) as ReadableStream<Uint8Array>;
}

/** Streams one MCP request to an upstream and its response back without buffering; the timeout covers only connect and headers. */
export class McpProxy {
  constructor(private readonly timeoutMs: number) {}

  async forward(target: ProxyTarget, req: Request, res: Response): Promise<ProxyOutcome> {
    const abort = new AbortController();
    const onClose = (): void => abort.abort();
    res.on('close', onClose);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, this.timeoutMs);
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(target.url, {
        method: req.method,
        headers: requestHeaders(req.headers, target.header),
        body: requestBody(req),
        duplex: 'half',
        redirect: 'manual',
        signal: abort.signal,
      } as RequestInit);
    } catch (error) {
      res.off('close', onClose);
      return timedOut ? { kind: 'timeout', reason: `No response headers within ${this.timeoutMs} ms` } : { kind: 'unreachable', reason: upstreamErrorReason(error) };
    } finally {
      clearTimeout(timer);
    }
    if (upstream.status === 401) {
      res.off('close', onClose);
      await upstream.body?.cancel();
      return { kind: 'credential_rejected' };
    }
    res.writeHead(upstream.status, responseHeaders(upstream.headers));
    res.flushHeaders();
    if (upstream.body === null) {
      res.end();
    } else {
      await pipeline(Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream), res).catch(() => res.destroy());
    }
    res.off('close', onClose);
    return { kind: 'relayed', status: upstream.status };
  }
}
