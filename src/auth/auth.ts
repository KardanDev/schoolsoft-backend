import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { organization } from 'better-auth/plugins';
import type { AppConfig } from '../config.js';
import type { DatabaseService } from '../infrastructure/database.service.js';
import type { RedisService } from '../infrastructure/redis.service.js';
import type { EmailTransport } from '../notifications/email.service.js';

export const authCookiePrefix = 'schoolsoft';

export function createAuth(
  config: AppConfig,
  database: DatabaseService,
  redis: RedisService,
  email: EmailTransport,
) {
  const verifyEmail = config.EMAIL_MODE === 'resend';
  return betterAuth({
    appName: 'SchoolSoft',
    baseURL: config.WEB_ORIGIN,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.WEB_ORIGIN],
    database: prismaAdapter(database, {
      provider: 'postgresql',
      transaction: true,
    }),
    secondaryStorage: redis.authStorage,
    session: { storeSessionInDatabase: true },
    emailAndPassword: {
      enabled: true,
      disableSignUp: !config.ALLOW_SIGNUP,
      requireEmailVerification: verifyEmail,
      minPasswordLength: 12,
    },
    emailVerification: {
      sendOnSignUp: verifyEmail,
      sendOnSignIn: verifyEmail,
      async sendVerificationEmail({ user, url }) {
        await email.send({
          to: user.email,
          subject: 'Verify your SchoolSoft email',
          text: `Confirm your email address to sign in to SchoolSoft:\n\n${url}`,
        });
      },
    },
    advanced: {
      cookiePrefix: authCookiePrefix,
      useSecureCookies: config.WEB_ORIGIN.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-schoolsoft-client-ip'] },
    },
    rateLimit: { enabled: true, storage: 'secondary-storage' },
    plugins: [organization({ allowUserToCreateOrganization: false })],
  });
}

export type SchoolAuth = ReturnType<typeof createAuth>;
