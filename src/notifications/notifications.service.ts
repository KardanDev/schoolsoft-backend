import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { RedisService } from '../infrastructure/redis.service.js';
import { EMAIL_TRANSPORT, type EmailTransport } from './email.service.js';

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(EMAIL_TRANSPORT) private readonly email: EmailTransport,
  ) {}

  async sendTest(
    user: { id: string; email: string; emailVerified: boolean },
    tenant: { canSendNotification: boolean; organization: { name: string } },
  ) {
    if (
      !tenant.canSendNotification ||
      (this.config.EMAIL_MODE === 'resend' && !user.emailVerified)
    ) {
      throw new ForbiddenException(
        'You do not have permission to send this notification',
      );
    }
    if (!(await this.redis.reserveNotification(user.id, 60))) {
      throw new HttpException(
        'Wait a minute before sending another email',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    try {
      const delivery = await this.email.send({
        to: user.email,
        subject: 'SchoolSoft test notification',
        text: `Email notifications are configured for ${tenant.organization.name}.`,
        idempotencyKey: `schoolsoft-demo/${randomUUID()}`,
      });
      return { delivery };
    } catch {
      throw new BadGatewayException(
        'Email delivery is temporarily unavailable',
      );
    }
  }
}
