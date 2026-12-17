import type { Provider } from '@nestjs/common';
import { ClientMetadataResolver, type Fetcher } from './client-metadata.js';

export const CLIENT_METADATA_FETCHER = Symbol('CLIENT_METADATA_FETCHER');

export const clientMetadataProviders: Provider[] = [
  { provide: CLIENT_METADATA_FETCHER, useValue: ((url, init) => fetch(url, init)) satisfies Fetcher },
  {
    provide: ClientMetadataResolver,
    useFactory: (fetcher: Fetcher): ClientMetadataResolver => new ClientMetadataResolver(fetcher),
    inject: [CLIENT_METADATA_FETCHER],
  },
];
