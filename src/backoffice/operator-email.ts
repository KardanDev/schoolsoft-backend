import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AppConfig } from '../config.js';
import {
  backofficeResendTransport,
  type EmailTransport,
} from '../notifications/email.service.js';

export function operatorEmailTransport(
  config: AppConfig,
  email: EmailTransport,
): EmailTransport {
  const resend = backofficeResendTransport(config);
  if (resend) return resend;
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
