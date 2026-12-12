import { Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { SentryGlobalFilter, SentryModule } from '@sentry/nestjs/setup';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { AuditService } from './audit/audit.service.js';
import { createAuth } from './auth/auth.js';
import { BackofficeController } from './backoffice/backoffice.controller.js';
import {
  createOperatorAuth,
  OPERATOR_AUTH,
} from './backoffice/operator-auth.js';
import { SchoolRegistryService } from './backoffice/school-registry.service.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { HealthController } from './health.controller.js';
import { DatabaseService } from './infrastructure/database.service.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { RedisService } from './infrastructure/redis.service.js';
import {
  EMAIL_TRANSPORT,
  type EmailTransport,
} from './notifications/email.service.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { PrincipalActivationController } from './onboarding/principal-activation.controller.js';
import { PrincipalInvitationsService } from './onboarding/principal-invitations.service.js';
import { SchoolsController } from './tenants/schools.controller.js';
import { TenantsController } from './tenants/tenants.controller.js';
import { TenantsService } from './tenants/tenants.service.js';

import { WorkspaceController } from './workspace.controller.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({})
export class AppModule {
  static configure(config: AppConfig, email?: EmailTransport): DynamicModule {
    const infrastructure = InfrastructureModule.configure(config, email);
    const observe =
      process.env.OBSERVE_APP_KEY && process.env.OBSERVE_APP_SECRET
        ? [
            ObserveModule.forRoot({
              appKey: process.env.OBSERVE_APP_KEY,
              appSecret: process.env.OBSERVE_APP_SECRET,
              serviceId: 'schoolsoft-api',
            }),
          ]
        : [];
    return {
      module: AppModule,
      imports: [
        infrastructure,
        AuthModule.forRootAsync({
          imports: [infrastructure],
          inject: [APP_CONFIG, DatabaseService, RedisService, EMAIL_TRANSPORT],
          useFactory: (
            settings: AppConfig,
            database: DatabaseService,
            redis: RedisService,
            transport: EmailTransport,
          ) => ({
            auth: createAuth(settings, database, redis, transport),
            disableTrustedOriginsCors: true,
            bodyParser: {
              json: { limit: '32kb' },
              urlencoded: { enabled: false },
            },
          }),
        }),
        SentryModule.forRoot(),
        ...observe,
      ],
      controllers: [
        BackofficeController,
        HealthController,
        PrincipalActivationController,
        SchoolsController,
        TenantsController,
        WorkspaceController,
      ],
      providers: [
        AuditService,
        SchoolRegistryService,
        PrincipalInvitationsService,
        {
          provide: OPERATOR_AUTH,
          inject: [APP_CONFIG, DatabaseService, RedisService, EMAIL_TRANSPORT],
          useFactory: createOperatorAuth,
        },
        TenantsService,
        NotificationsService,
        {
          provide: APP_FILTER,
          inject: [HttpAdapterHost],
          useFactory: (host: HttpAdapterHost) =>
            new SentryGlobalFilter(host.httpAdapter),
        },
      ],
    };
  }
}
