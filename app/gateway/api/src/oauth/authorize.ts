import { ClientRegistrationError, type ClientMetadataResolver } from './client-metadata.js';
import type { AuthCodeStore } from './auth-codes.js';
import { resourceUrl } from './discovery.js';
import type { AuthorizationRequest, PendingAuthorizations } from './pending-authorizations.js';

export interface AuthenticatedUser {
  id: number;
  username: string;
}

export interface UpstreamGrants {
  isAllowed(userId: number, upstream: string): Promise<boolean>;
}

export const UPSTREAM_GRANTS = Symbol('UPSTREAM_GRANTS');

export interface AuthorizeErrorBody {
  error: string;
  error_description: string;
  iss: string;
}

export type AuthorizeStart =
  | { kind: 'login'; requestId: string; location: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'error'; status: 400; body: AuthorizeErrorBody };

const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

class RedirectError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function single(params: Record<string, unknown>, name: string): string | undefined {
  const value = params[name];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new RedirectError('invalid_request', `${name} must be given once`);
  }
  return value;
}

/** Authorization endpoint logic; login code calls complete() once the user is authenticated. */
export class AuthorizationService {
  constructor(
    private readonly options: { issuer: string; upstreams: { list(): Promise<{ name: string }[]> } },
    private readonly clients: ClientMetadataResolver,
    private readonly pendingRequests: PendingAuthorizations,
    private readonly grants: UpstreamGrants,
    private readonly codes: AuthCodeStore,
  ) {}

  async start(params: Record<string, unknown>): Promise<AuthorizeStart> {
    const clientId = params.client_id;
    const redirectUri = params.redirect_uri;
    if (typeof clientId !== 'string' || typeof redirectUri !== 'string') {
      return this.errorPage('invalid_request', 'client_id and redirect_uri are required once each');
    }
    let clientName: string | undefined;
    try {
      clientName = (await this.clients.assertRedirectUri(clientId, redirectUri)).clientName;
    } catch (err) {
      if (err instanceof ClientRegistrationError) {
        return this.errorPage(err.code, err.message);
      }
      throw err;
    }
    let state: string | undefined;
    try {
      state = single(params, 'state');
      const names = (await this.options.upstreams.list()).map((u) => u.name);
      const request = this.validate(params, { clientId, clientName, redirectUri }, names);
      const requestId = this.pendingRequests.create(request);
      return { kind: 'login', requestId, location: `${this.options.issuer}/login?request=${requestId}` };
    } catch (err) {
      if (err instanceof RedirectError) {
        return { kind: 'redirect', location: this.redirect(redirectUri, { error: err.code, error_description: err.message, state }) };
      }
      throw err;
    }
  }

  pending(requestId: string): AuthorizationRequest | undefined {
    return this.pendingRequests.get(requestId);
  }

  /** Finishes a pending request for an authenticated user; returns the client redirect URL. */
  async complete(requestId: string, user: AuthenticatedUser): Promise<string> {
    const request = this.pendingRequests.take(requestId);
    if (!(await this.grants.isAllowed(user.id, request.upstream))) {
      return this.redirect(request.redirectUri, {
        error: 'access_denied',
        error_description: 'user has no access to this server',
        state: request.state,
      });
    }
    const code = await this.codes.issue({
      userId: user.id,
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      resource: request.resource,
      scope: request.scope,
    });
    return this.redirect(request.redirectUri, { code, state: request.state });
  }

  private validate(
    params: Record<string, unknown>,
    client: { clientId: string; clientName: string | undefined; redirectUri: string },
    upstreams: string[],
  ): AuthorizationRequest {
    if (single(params, 'response_type') !== 'code') {
      throw new RedirectError('unsupported_response_type', 'response_type must be code');
    }
    const state = single(params, 'state');
    if (state === undefined || state === '') {
      throw new RedirectError('invalid_request', 'state is required');
    }
    const codeChallenge = single(params, 'code_challenge');
    if (codeChallenge === undefined || !CODE_CHALLENGE.test(codeChallenge)) {
      throw new RedirectError('invalid_request', 'code_challenge must be a S256 challenge');
    }
    if (single(params, 'code_challenge_method') !== 'S256') {
      throw new RedirectError('invalid_request', 'code_challenge_method must be S256');
    }
    const scope = single(params, 'scope');
    const resource = single(params, 'resource');
    const upstream = upstreams.find((name) => resourceUrl(this.options.issuer, name) === resource);
    if (resource === undefined || upstream === undefined) {
      throw new RedirectError('invalid_target', 'resource must be a /mcp/<name> URL of this gateway');
    }
    return { ...client, state, codeChallenge, resource, upstream, scope };
  }

  private redirect(redirectUri: string, values: Record<string, string | undefined>): string {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries({ ...values, iss: this.options.issuer })) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    return url.href;
  }

  private errorPage(error: string, description: string): AuthorizeStart {
    return { kind: 'error', status: 400, body: { error, error_description: description, iss: this.options.issuer } };
  }
}
