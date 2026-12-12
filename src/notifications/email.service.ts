import { Inject, Injectable } from '@nestjs/common';
import { Resend } from 'resend';
import { APP_CONFIG, type AppConfig } from '../config.js';

export type Email = {
  to: string;
  subject: string;
  text: string;
  idempotencyKey?: string;
};

export interface EmailTransport {
  send(email: Email): Promise<'sent' | 'preview'>;
}

export const EMAIL_TRANSPORT = Symbol('EMAIL_TRANSPORT');

export function backofficeResendTransport(config: AppConfig) {
  const { BACKOFFICE_EMAIL_FROM: from, BACKOFFICE_RESEND_API_KEY: apiKey } =
    config;
  if (!from || !apiKey) return;
  return new ResendEmailTransport({
    ...config,
    EMAIL_MODE: 'resend',
    EMAIL_FROM: from,
    RESEND_API_KEY: apiKey,
  });
}

@Injectable()
export class ResendEmailTransport implements EmailTransport {
  private readonly client?: Resend;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    if (config.EMAIL_MODE === 'resend')
      this.client = new Resend(config.RESEND_API_KEY);
  }

  async send(email: Email) {
    if (!this.client) return 'preview';
    try {
      const { data, error } = await this.client.emails.send(
        {
          from: this.config.EMAIL_FROM!,
          to: email.to,
          subject: email.subject,
          text: email.text,
        },
        { idempotencyKey: email.idempotencyKey },
      );
      if (!error && data?.id) return 'sent';
    } catch {
      // Do not include provider response bodies or message content in application errors.
    }
    throw new Error('Email provider did not accept the message');
  }
}
