import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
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
    disabledPaths: ['/sign-up/email'],
    database: prismaAdapter(database, {
      provider: 'postgresql',
      transaction: true,
    }),
    secondaryStorage: redis.authStorage,
    session: { storeSessionInDatabase: true },
    databaseHooks: {
      session: {
        create: {
          async before(session) {
            const user = await database.user.findUnique({
              where: { id: session.userId },
              select: { systemAdmin: true },
            });
            if (user?.systemAdmin) {
              throw new APIError('UNAUTHORIZED', {
                message: 'Unable to sign in',
              });
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: verifyEmail,
      minPasswordLength: 12,
    },
    emailVerification: {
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
    rateLimit: {
      enabled: true,
      storage: 'secondary-storage',
      // Browser fixtures run on one loopback IP instead of independent clients.
      customRules:
        config.APP_ENV === 'test'
          ? { '/sign-in/email': { window: 10, max: 20 } }
          : undefined,
    },
    plugins: [organization({ allowUserToCreateOrganization: false })],
  });
}

export type SchoolAuth = ReturnType<typeof createAuth>;
