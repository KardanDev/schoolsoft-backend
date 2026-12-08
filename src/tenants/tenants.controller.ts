import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
  type SchemaObject,
} from '@nestjs/swagger';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import type { SchoolAuth } from '../auth/auth.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  organizationSchema,
  organizationsSchema,
  overviewSchema,
} from '../openapi/schemas.js';
import { createTenantInput } from './tenant-input.js';
import { TenantsService } from './tenants.service.js';

@Controller('v1/organizations')
@ApiTags('Organizations')
@ApiSecurity({ gatewayKey: [], sessionCookie: [] })
@ApiUnauthorizedResponse({
  description: 'Gateway authorization or user session is missing or invalid',
})
export class TenantsController {
  constructor(
    @Inject(TenantsService) private readonly tenants: TenantsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List organizations the signed-in user belongs to' })
  @ApiOkResponse({ schema: organizationsSchema })
  list(@Session() session: UserSession<SchoolAuth>) {
    return this.tenants.list(session.user.id);
  }

  @Post()
  @ApiOperation({
    summary: 'Create an organization with the signed-in user as owner',
  })
  @ApiBody({
    schema: z.toJSONSchema(createTenantInput, {
      target: 'openapi-3.0',
      io: 'input',
    }) as SchemaObject,
  })
  @ApiCreatedResponse({ schema: organizationSchema })
  @ApiBadRequestResponse({
    description: 'Organization name or slug is invalid',
  })
  @ApiForbiddenResponse({ description: 'Email verification is required' })
  @ApiConflictResponse({
    description: 'The organization slug is already in use',
  })
  create(@Body() input: unknown, @Session() session: UserSession<SchoolAuth>) {
    return this.tenants.create(session.user, input);
  }

  @Get(':slug/overview')
  @ApiOperation({
    summary: 'Get organization membership and notification permissions',
  })
  @ApiOkResponse({ schema: overviewSchema })
  @ApiNotFoundResponse({
    description: 'The organization is not visible to the signed-in user',
  })
  overview(
    @Param('slug') slug: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    return this.tenants.overview(session.user.id, slug);
  }

  @Post(':slug/notifications/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a test email to the signed-in user' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: { delivery: { type: 'string', enum: ['sent', 'preview'] } },
      required: ['delivery'],
    },
  })
  @ApiForbiddenResponse({
    description: 'Test email is unavailable to this member',
  })
  @ApiNotFoundResponse({
    description: 'The organization is not visible to the signed-in user',
  })
  @ApiResponse({
    status: 429,
    description: 'The test-email cooldown is active',
  })
  @ApiResponse({
    status: 502,
    description: 'Email delivery is temporarily unavailable',
  })
  async sendTestNotification(
    @Param('slug') slug: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    const tenant = await this.tenants.overview(session.user.id, slug);
    return this.notifications.sendTest(session.user, tenant);
  }
}
