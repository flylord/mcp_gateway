import type { Upstream } from '../config/upstreams.js';

export const UPSTREAM_AUTHORIZATION = Symbol('UPSTREAM_AUTHORIZATION');

/** Supplies the Authorization header value for a user's request to an upstream. */
export interface UpstreamAuthorization {
  authorization(upstream: Upstream, userId: number): Promise<string | undefined>;
}

/** Placeholder until credential injection exists: sends no credential. */
export const noUpstreamAuthorization: UpstreamAuthorization = {
  authorization: async () => undefined,
};
