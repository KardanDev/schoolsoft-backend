import { Controller, Get, Inject } from '@nestjs/common';
import {
  OptionalAuth,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import type { SchoolAuth } from './auth/auth.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { TenantsService } from './tenants/tenants.service.js';

@Controller('v1/workspace')
export class WorkspaceController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TenantsService) private readonly tenants: TenantsService,
  ) {}

  @OptionalAuth()
  @Get()
  async workspace(
    @Session() session: UserSession<SchoolAuth> | undefined | null,
  ) {
    if (!session) {
      return {
        viewer: null,
        allowSignup: this.config.ALLOW_SIGNUP,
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
