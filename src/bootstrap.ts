import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import type { RequestHandler } from 'express';
import { AppModule, ObserveInstrument } from './app.module.js';
import {
  OPERATOR_AUTH,
  operatorAuthPath,
  operatorAuthRoutes,
  type OperatorAuth,
} from './backoffice/operator-auth.js';
import type { AppConfig } from './config.js';
import { gateway } from './gateway.js';
import type { EmailTransport } from './notifications/email.service.js';
import {
  documentPath,
  mountApiReference,
  referencePath,
} from './openapi/openapi.js';

export async function createApp(config: AppConfig, email?: EmailTransport) {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.configure(config, email),
    {
      bodyParser: false,
      instrument:
        process.env.OBSERVE_APP_KEY && process.env.OBSERVE_APP_SECRET
          ? ObserveInstrument
          : undefined,
    },
  );
  app.disable('x-powered-by');
  const exposeReference = config.APP_ENV === 'development';
  app.use(
    gateway(
      config.API_GATEWAY_KEY,
      exposeReference ? [referencePath, documentPath] : [],
    ),
  );
  const operatorAuth = app.get<OperatorAuth>(OPERATOR_AUTH);
  const operatorHandler = operatorAuth && toNodeHandler(operatorAuth);
  const operatorPaths = new Set<string>(
    operatorAuthRoutes.map((route) => `${operatorAuthPath}${route}`),
  );
  app.use(((request, response, next) => {
    if (!request.path.startsWith(`${operatorAuthPath}/`)) return next();
    if (
      !operatorHandler ||
      request.method !== 'POST' ||
      !operatorPaths.has(request.path)
    ) {
      response.sendStatus(404);
      return;
    }
    if (request.get('origin') !== config.BACKOFFICE_ORIGIN) {
      response.sendStatus(403);
      return;
    }
    void operatorHandler(request, response).catch(next);
  }) satisfies RequestHandler);
  if (exposeReference) mountApiReference(app);
  return app;
}
