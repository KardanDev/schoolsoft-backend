import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { DatabaseService } from './infrastructure/database.service.js';
import { RedisService } from './infrastructure/redis.service.js';

@AllowAnonymous()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    try {
      await Promise.all([this.database.$queryRaw`SELECT 1`, this.redis.ping()]);
      return this.live();
    } catch {
      throw new ServiceUnavailableException('Dependencies unavailable');
    }
  }
}
