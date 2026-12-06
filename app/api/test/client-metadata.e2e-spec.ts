import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import type { GatewayConfig } from '../src/config/load-config.js';
import { ClientMetadataResolver } from '../src/oauth/client-metadata.js';
import { CLIENT_METADATA_FETCHER } from '../src/oauth/client-metadata.provider.js';

const clientId = 'https://chatgpt.com/oauth/abc/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const config = { env: { issuer: 'https://gw.example.com' }, upstreams: [] } as unknown as GatewayConfig;

describe('ClientMetadataResolver in AppModule', () => {
  it('uses the injected fetcher', async () => {
    const urls: string[] = [];
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(CLIENT_METADATA_FETCHER)
      .useValue(async (url: string): Promise<Response> => {
        urls.push(url);
        return new Response(JSON.stringify({ client_id: clientId, redirect_uris: [redirectUri] }), {
          headers: { 'content-type': 'application/json' },
        });
      })
      .compile();
    const resolver = moduleRef.get(ClientMetadataResolver);
    await expect(resolver.assertRedirectUri(clientId, redirectUri)).resolves.toMatchObject({ clientId });
    expect(urls).toEqual([clientId]);
    await moduleRef.close();
  });
});
