import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AppConfig } from '../config.js';
import {
  ResendEmailTransport,
  type EmailTransport,
} from '../notifications/email.service.js';

export function operatorEmailTransport(
  config: AppConfig,
  email: EmailTransport,
): EmailTransport {
  if (config.BACKOFFICE_EMAIL_FROM) {
    return new ResendEmailTransport({
      ...config,
      EMAIL_MODE: 'resend',
      EMAIL_FROM: config.BACKOFFICE_EMAIL_FROM,
      RESEND_API_KEY: config.BACKOFFICE_RESEND_API_KEY,
    });
  }
  if (config.EMAIL_MODE === 'resend') return email;

  return {
    async send(message) {
      const path = config.BACKOFFICE_EMAIL_PREVIEW_PATH;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `${message.subject}\n\n${message.text}\n`, {
        mode: 0o600,
      });
      return 'preview';
    },
  };
}
