import { z } from 'zod';

const schema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    DATABASE_URL: z
      .url({ protocol: /^(postgres|postgresql)$/ })
      .refine((value) => {
        const url = URL.parse(value);
        return Boolean(
          url?.hostname || url?.searchParams.get('host')?.startsWith('/'),
        );
      }, 'Use a PostgreSQL URL with a host or Unix socket'),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),
    REDIS_URL: z
      .url({ protocol: /^rediss?$/, hostname: /.+/ })
      .refine(
        (value) => /^(\/\d*)?$/.test(URL.parse(value)?.pathname ?? ''),
        'Use a nonnegative Redis database number after the host',
      ),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32)
      .refine(
        (value) => value !== 'replace-with-at-least-32-random-characters',
        'Generate a random secret for this environment',
      ),
    WEB_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine(
        (value) => URL.parse(value)?.origin === value,
        'Use an HTTP(S) origin without a trailing slash or path',
      ),
    API_GATEWAY_KEY: z.string().min(32).optional(),
    BACKOFFICE_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine((value) => URL.parse(value)?.origin === value)
      .optional(),
    BACKOFFICE_AUTH_SECRET: z.string().min(32).optional(),
    BACKOFFICE_EMAIL_FROM: z.string().min(1).optional(),
    BACKOFFICE_RESEND_API_KEY: z.string().min(1).optional(),
    BACKOFFICE_EMAIL_PREVIEW_PATH: z
      .string()
      .min(1)
      .default('.tmp/backoffice-email.txt'),
    EMAIL_MODE: z.enum(['preview', 'resend']).default('preview'),
    EMAIL_FROM: z.string().min(1).optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
  })
  .superRefine((config, context) => {
    if (config.BACKOFFICE_ORIGIN) {
      const origin = URL.parse(config.BACKOFFICE_ORIGIN);
      const localPreview =
        origin?.protocol === 'http:' &&
        (['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) ||
          origin.hostname.endsWith('.localhost'));
      if (
        (config.BACKOFFICE_EMAIL_FROM && !config.BACKOFFICE_RESEND_API_KEY) ||
        (config.EMAIL_MODE === 'preview' &&
          !localPreview &&
          !config.BACKOFFICE_EMAIL_FROM)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['BACKOFFICE_EMAIL_FROM'],
          message:
            'Hosted Backoffice requires a sender and a Backoffice Resend API key when school email is in preview mode',
        });
      }
      if (
        URL.parse(config.BACKOFFICE_ORIGIN)?.hostname ===
          URL.parse(config.WEB_ORIGIN)?.hostname ||
        (config.APP_ENV === 'production' &&
          !config.BACKOFFICE_ORIGIN.startsWith('https://'))
      ) {
        context.addIssue({
          code: 'custom',
          path: ['BACKOFFICE_ORIGIN'],
          message: 'Use a separate hostname and HTTPS in production',
        });
      }
      if (
        !config.BACKOFFICE_AUTH_SECRET ||
        config.BACKOFFICE_AUTH_SECRET === config.BETTER_AUTH_SECRET
      ) {
        context.addIssue({
          code: 'custom',
          path: ['BACKOFFICE_AUTH_SECRET'],
          message:
            'Generate a separate random Backoffice authentication secret',
        });
      }
    }
    if (config.APP_ENV === 'production') {
      if (!config.WEB_ORIGIN.startsWith('https://')) {
        context.addIssue({
          code: 'custom',
          path: ['WEB_ORIGIN'],
          message: 'HTTPS is required',
        });
      }
      if (!config.API_GATEWAY_KEY) {
        context.addIssue({
          code: 'custom',
          path: ['API_GATEWAY_KEY'],
          message: 'Required in production',
        });
      }
      if (config.EMAIL_MODE !== 'resend') {
        context.addIssue({
          code: 'custom',
          path: ['EMAIL_MODE'],
          message: 'Use resend in production',
        });
      }
    }
    if (config.EMAIL_MODE === 'resend') {
      for (const key of ['EMAIL_FROM', 'RESEND_API_KEY'] as const) {
        if (!config[key]) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required for Resend delivery',
          });
        }
      }
    }
  });

export type AppConfig = z.infer<typeof schema>;
export const APP_CONFIG = Symbol('APP_CONFIG');

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues.map(
      ({ path, message }) => `${path.join('.')}: ${message}`,
    );
    throw new Error(`Invalid configuration: ${details.join('; ')}`);
  }
  return result.data;
}
