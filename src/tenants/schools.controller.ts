import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  AllowAnonymous,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import type { SchoolAuth } from '../auth/auth.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  notificationDeliverySchema,
  schoolOverviewSchema,
  schoolSummarySchema,
} from '../openapi/schemas.js';
import { TenantsService } from './tenants.service.js';

@Controller('v1/schools')
@ApiTags('Schools')
@ApiUnauthorizedResponse({
  description: 'Required authorization is missing or invalid',
})
export class SchoolsController {
  constructor(
    @Inject(TenantsService) private readonly tenants: TenantsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @AllowAnonymous()
  @Get(':subdomain')
  @ApiOperation({ summary: 'Resolve the public school sign-in identity' })
  @ApiSecurity({ gatewayKey: [] })
  @ApiOkResponse({ schema: schoolSummarySchema })
  @ApiNotFoundResponse({ description: 'School address is not registered' })
  summary(@Param('subdomain') subdomain: string) {
    return this.tenants.schoolSummary(subdomain);
  }

  @Get(':subdomain/overview')
  @ApiOperation({ summary: 'Get the signed-in member’s school overview' })
  @ApiSecurity({ gatewayKey: [], sessionCookie: [] })
  @ApiOkResponse({ schema: schoolOverviewSchema })
  @ApiNotFoundResponse({
    description: 'School is unavailable to the signed-in user',
  })
  async overview(
    @Param('subdomain') subdomain: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    const { id, name } = session.user;
    const overview = await this.tenants.schoolOverview(id, subdomain);
    return { ...overview, viewer: { id, name } };
  }

  @Post(':subdomain/notifications/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a school test email to the signed-in user' })
  @ApiSecurity({ gatewayKey: [], sessionCookie: [] })
  @ApiOkResponse({ schema: notificationDeliverySchema })
  @ApiNotFoundResponse({
    description: 'School is unavailable to the signed-in user',
  })
  @ApiForbiddenResponse({
    description: 'Test email is unavailable to this member',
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
    @Param('subdomain') subdomain: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    const tenant = await this.tenants.schoolOverview(
      session.user.id,
      subdomain,
    );
    return this.notifications.sendTest(session.user, tenant);
  }
}
