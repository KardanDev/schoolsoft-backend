import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { AppConfig } from './config.js';
import { gateway } from './gateway.js';
import type { EmailTransport } from './notifications/email.service.js';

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
  app.use(gateway(config.API_GATEWAY_KEY));
  return app;
}
