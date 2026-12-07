import { z } from 'zod';

const connectionUrl = (protocols: string[]) =>
  z
    .url()
    .refine(
      (value) => protocols.includes(new URL(value).protocol),
      'Unexpected connection protocol',
    );

const schema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    DATABASE_URL: connectionUrl(['postgresql:', 'postgres:']),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),
    REDIS_URL: connectionUrl(['redis:', 'rediss:']),
    BETTER_AUTH_SECRET: z.string().min(32),
    WEB_ORIGIN: z.url().refine((value) => {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && url.origin === value;
    }, 'Use an HTTP(S) origin without a trailing slash or path'),
    API_GATEWAY_KEY: z.string().min(32).optional(),
    ALLOW_SIGNUP: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    EMAIL_MODE: z.enum(['preview', 'resend']).default('preview'),
    EMAIL_FROM: z.string().min(1).optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
  })
  .superRefine((config, context) => {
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
