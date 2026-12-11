import type { INestApplication } from '@nestjs/common';
import { createApp } from '../bootstrap.js';
import { readConfig } from '../config.js';
import { createOpenApiDocument } from './openapi.js';

describe('SchoolSoft API contract', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(
      readConfig({
        APP_ENV: 'test',
        WEB_ORIGIN: 'https://schoolsoft.example',
        DATABASE_URL: 'postgresql://test@localhost/schoolsoft',
        REDIS_URL: 'redis://localhost:6379',
        BETTER_AUTH_SECRET: 'test-only-secret-with-more-than-32-characters',
      }),
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('covers the supported operations and requires summaries and response schemas for Nest routes', () => {
    const { paths, components } = createOpenApiDocument(app);

    expect(paths['/health/live'].get?.security).toEqual([]);
    expect(paths['/health/ready'].get?.responses['503']).toBeDefined();
    expect(paths['/v1/workspace'].get?.security).toEqual([{ gatewayKey: [] }]);
    expect(paths['/v1/organizations'].get?.security).toEqual([
      { gatewayKey: [], sessionCookie: [] },
    ]);
    expect(paths['/v1/organizations'].post?.requestBody).toBeDefined();
    expect(paths['/v1/organizations/{slug}/overview'].get).toBeDefined();
    expect(paths['/v1/schools/{subdomain}'].get?.security).toEqual([
      { gatewayKey: [] },
    ]);
    expect(paths['/v1/schools/{subdomain}/overview'].get?.security).toEqual([
      { gatewayKey: [], sessionCookie: [] },
    ]);
    expect(
      paths['/v1/organizations/{slug}/notifications/test'].post?.responses[
        '429'
      ],
    ).toBeDefined();
    expect(paths['/api/auth/sign-up/email']).toBeUndefined();
    expect(paths['/v1/backoffice/session'].get).toBeDefined();
    expect(paths['/api/auth/sign-in/email'].post).toBeDefined();
    expect(paths['/api/auth/verify-email'].get).toBeDefined();
    expect(paths['/api/auth/sign-out'].post).toBeDefined();
    expect(components?.securitySchemes?.sessionCookie).toMatchObject({
      in: 'cookie',
      name: '__Secure-schoolsoft.session_token',
    });

    const methods = [
      'get',
      'post',
      'put',
      'patch',
      'delete',
      'head',
      'options',
    ] as const;
    for (const [path, operations] of Object.entries(paths)) {
      if (path.startsWith('/api/auth/')) continue;

      for (const method of methods) {
        const operation = operations[method];
        if (!operation) continue;
        const route = `${method.toUpperCase()} ${path}`;
        expect(operation.summary, route).toBeTruthy();
        expect(operation.security, route).toBeDefined();
        const success = Object.entries(operation.responses).find(([status]) =>
          /^2\d\d$/.test(status),
        );
        expect(success, route).toBeDefined();
        if (success && success[0] !== '204') {
          expect(success[1], route).toMatchObject({
            content: { 'application/json': { schema: expect.any(Object) } },
          });
        }
      }
    }
  });
});
