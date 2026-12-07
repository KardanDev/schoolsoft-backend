import { Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import {
  EMAIL_TRANSPORT,
  ResendEmailTransport,
  type EmailTransport,
} from '../notifications/email.service.js';
import { DatabaseService } from './database.service.js';
import { RedisService } from './redis.service.js';

@Module({})
export class InfrastructureModule {
  static configure(config: AppConfig, email?: EmailTransport): DynamicModule {
    return {
      module: InfrastructureModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        DatabaseService,
        RedisService,
        email
          ? { provide: EMAIL_TRANSPORT, useValue: email }
          : { provide: EMAIL_TRANSPORT, useClass: ResendEmailTransport },
      ],
      exports: [APP_CONFIG, DatabaseService, RedisService, EMAIL_TRANSPORT],
    };
  }
}
