import { Controller, Get, Inject } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  OptionalAuth,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import type { SchoolAuth } from './auth/auth.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { workspaceSchema } from './openapi/schemas.js';
import { TenantsService } from './tenants/tenants.service.js';

@Controller('v1/workspace')
@ApiTags('Workspace')
export class WorkspaceController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TenantsService) private readonly tenants: TenantsService,
  ) {}

  @OptionalAuth()
  @Get()
  @ApiOperation({ summary: 'Get the signed-in workspace or sign-in settings' })
  @ApiSecurity({ gatewayKey: [] })
  @ApiOkResponse({ schema: workspaceSchema })
  @ApiUnauthorizedResponse({
    description: 'Gateway authorization is missing or invalid',
  })
  async workspace(
    @Session() session: UserSession<SchoolAuth> | undefined | null,
  ) {
    if (!session) {
      return {
        viewer: null,
        allowSignup: false,
        requireVerification: this.config.EMAIL_MODE === 'resend',
      };
    }
    const { id, name, email } = session.user;
    return {
      viewer: { id, name, email },
      organizations: await this.tenants.list(id),
    };
  }
}
