import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { DatabaseService } from './infrastructure/database.service.js';
import { RedisService } from './infrastructure/redis.service.js';
import { healthSchema } from './openapi/schemas.js';

@AllowAnonymous()
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('live')
  @ApiOperation({
    summary: 'Check that the API process is running',
    security: [],
  })
  @ApiOkResponse({ schema: healthSchema })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Check PostgreSQL and Redis readiness',
    security: [],
  })
  @ApiOkResponse({ schema: healthSchema })
  @ApiServiceUnavailableResponse({ description: 'A dependency is unavailable' })
  async ready() {
    try {
      await Promise.all([this.database.$queryRaw`SELECT 1`, this.redis.ping()]);
      return this.live();
    } catch {
      throw new ServiceUnavailableException('Dependencies unavailable');
    }
  }
}
