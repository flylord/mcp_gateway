export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface ClientMetadata {
  clientId: string;
  clientName: string | undefined;
  redirectUris: string[];
}

export interface ResolverOptions {
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
}

const MAX_BYTES = 64 * 1024;

export class ClientRegistrationError extends Error {
  constructor(
    readonly code: 'invalid_client' | 'invalid_request',
    message: string,
  ) {
    super(message);
    this.name = 'ClientRegistrationError';
  }
}

/** CIMD client_id allowlist: only https://chatgpt.com/oauth/... */
export function isAllowedClientId(clientId: string): boolean {
  if (!URL.canParse(clientId)) {
    return false;
  }
  const url = new URL(clientId);
  if (url.href !== clientId) {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.hostname === 'chatgpt.com' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.hash === '' &&
    url.pathname.startsWith('/oauth/') &&
    url.pathname.length > '/oauth/'.length
  );
}

function invalidClient(message: string): ClientRegistrationError {
  return new ClientRegistrationError('invalid_client', message);
}

function supportsPublicAuth(doc: Record<string, unknown>): boolean {
  const method = doc.token_endpoint_auth_method;
  if (method === undefined || method === 'none') {
    return true;
  }
  const supported = doc.token_endpoint_auth_methods_supported;
  return Array.isArray(supported) && supported.includes('none');
}

function parseDocument(clientId: string, raw: unknown): ClientMetadata {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw invalidClient('client metadata is not a JSON object');
  }
  const doc = raw as Record<string, unknown>;
  if (doc.client_id !== clientId) {
    throw invalidClient('client metadata client_id does not match');
  }
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0) {
    throw invalidClient('client metadata has no redirect_uris');
  }
  for (const uri of uris) {
    if (typeof uri !== 'string' || !URL.canParse(uri) || new URL(uri).protocol !== 'https:') {
      throw invalidClient('client metadata has an invalid redirect_uri');
    }
  }
  if (!supportsPublicAuth(doc)) {
    throw invalidClient('client must be a public client');
  }
  return {
    clientId,
    clientName: typeof doc.client_name === 'string' ? doc.client_name : undefined,
    redirectUris: uris as string[],
  };
}

/** Fetches, validates and caches Client ID Metadata Documents. */
export class ClientMetadataResolver {
  private readonly cache = new Map<string, { metadata: ClientMetadata; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<ClientMetadata>>();
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(
    private readonly fetcher: Fetcher,
    options: ResolverOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? 60 * 60 * 1000;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? Date.now;
  }

  async resolve(clientId: string): Promise<ClientMetadata> {
    if (!isAllowedClientId(clientId)) {
      throw invalidClient('client_id is not allowed');
    }
    const cached = this.cache.get(clientId);
    if (cached !== undefined && cached.expiresAt > this.now()) {
      return cached.metadata;
    }
    let pending = this.inflight.get(clientId);
    if (pending === undefined) {
      pending = this.load(clientId).finally(() => this.inflight.delete(clientId));
      this.inflight.set(clientId, pending);
    }
    return pending;
  }

  async assertRedirectUri(clientId: string, redirectUri: string): Promise<ClientMetadata> {
    const metadata = await this.resolve(clientId);
    if (!metadata.redirectUris.includes(redirectUri)) {
      throw new ClientRegistrationError('invalid_request', 'redirect_uri is not registered for this client');
    }
    return metadata;
  }

  private async load(clientId: string): Promise<ClientMetadata> {
    const body = await this.download(clientId);
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw invalidClient('client metadata is not valid JSON');
      }
      throw err;
    }
    const metadata = parseDocument(clientId, raw);
    this.cache.set(clientId, { metadata, expiresAt: this.now() + this.ttlMs });
    return metadata;
  }

  private async download(clientId: string): Promise<string> {
    let response: Response;
    try {
      response = await this.fetcher(clientId, {
        redirect: 'error',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'unknown error';
      throw invalidClient(`client metadata fetch failed: ${reason}`);
    }
    if (response.status !== 200) {
      throw invalidClient(`client metadata fetch returned ${response.status}`);
    }
    const type = response.headers.get('content-type') ?? '';
    if (!/^application\/(?:[\w.+-]+\+)?json\b/i.test(type)) {
      throw invalidClient('client metadata is not JSON');
    }
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > MAX_BYTES) {
      throw invalidClient('client metadata is too large');
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) {
      throw invalidClient('client metadata is too large');
    }
    return new TextDecoder().decode(bytes);
  }
}
