import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import type { Request, Response } from 'express';
import { authCookiePrefix } from '../auth/auth.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { authPaths } from './auth-paths.js';

export const referencePath = '/docs';
export const documentPath = '/openapi.json';

export function createOpenApiDocument(app: INestApplication) {
  const { WEB_ORIGIN, BACKOFFICE_ORIGIN } = app.get<AppConfig>(APP_CONFIG);
  const sessionCookie = `${WEB_ORIGIN.startsWith('https:') ? '__Secure-' : ''}${authCookiePrefix}.session_token`;
  const options = new DocumentBuilder()
    .setTitle('SchoolSoft API')
    .setVersion('1')
    .setDescription(
      'Backend contract for SchoolSoft. Application traffic goes through the web proxy. The gateway header is required when configured.',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'x-schoolsoft-gateway',
        description: 'Server-side gateway credential',
      },
      'gatewayKey',
    )
    .addCookieAuth(
      sessionCookie,
      { type: 'apiKey', description: 'HttpOnly Better Auth session cookie' },
      'sessionCookie',
    )
    .addCookieAuth(
      `${BACKOFFICE_ORIGIN?.startsWith('https:') ? '__Secure-' : ''}schoolsoft-operator.session_token`,
      {
        type: 'apiKey',
        description:
          'HttpOnly Backoffice session after authenticator verification',
      },
      'operatorSession',
    )
    .build();

  const document = SwaggerModule.createDocument(app, options);
  return { ...document, paths: { ...document.paths, ...authPaths } };
}

export function mountApiReference(app: INestApplication) {
  const document = createOpenApiDocument(app);
  const adapter = app.getHttpAdapter();
  adapter.get(documentPath, (_request: Request, response: Response) => {
    response.json(document);
  });
  adapter.get(
    referencePath,
    apiReference({
      url: documentPath,
      hideTestRequestButton: true,
      showOperationId: false,
    }),
  );
}
