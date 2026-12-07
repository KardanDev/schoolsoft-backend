import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { SchoolAuth } from '../auth/auth.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { TenantsService } from './tenants.service.js';

@Controller('v1/organizations')
export class TenantsController {
  constructor(
    @Inject(TenantsService) private readonly tenants: TenantsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  list(@Session() session: UserSession<SchoolAuth>) {
    return this.tenants.list(session.user.id);
  }

  @Post()
  create(@Body() input: unknown, @Session() session: UserSession<SchoolAuth>) {
    return this.tenants.create(session.user, input);
  }

  @Get(':slug/overview')
  overview(
    @Param('slug') slug: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    return this.tenants.overview(session.user.id, slug);
  }

  @Post(':slug/notifications/test')
  @HttpCode(200)
  async sendTestNotification(
    @Param('slug') slug: string,
    @Session() session: UserSession<SchoolAuth>,
  ) {
    const tenant = await this.tenants.overview(session.user.id, slug);
    return this.notifications.sendTest(session.user, tenant);
  }
}
