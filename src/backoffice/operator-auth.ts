import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import type { AppConfig } from '../config.js';
import type { DatabaseService } from '../infrastructure/database.service.js';
import type { RedisService } from '../infrastructure/redis.service.js';

export const operatorAuthPath = '/api/operator-auth';
export const operatorAuthRoutes = [
  '/sign-in/email',
  '/two-factor/verify-totp',
  '/sign-out',
] as const;

export function createOperatorAuth(
  config: AppConfig,
  database: DatabaseService,
  redis: RedisService,
) {
  const { BACKOFFICE_ORIGIN: origin, BACKOFFICE_AUTH_SECRET: secret } = config;
  if (!origin || !secret) return null;

  return betterAuth({
    appName: 'SchoolSoft Backoffice',
    baseURL: origin,
    basePath: operatorAuthPath,
    secret,
    trustedOrigins: [origin],
    database: prismaAdapter(database, {
      provider: 'postgresql',
      transaction: true,
    }),
    secondaryStorage: redis.operatorAuthStorage,
    session: {
      modelName: 'operatorSession',
      storeSessionInDatabase: true,
      expiresIn: 8 * 60 * 60,
      disableSessionRefresh: true,
      additionalFields: {
        mfaVerified: { type: 'boolean', defaultValue: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          async before(session, context) {
            const operator = await database.user.findUnique({
              where: { id: session.userId },
              select: {
                systemAdmin: true,
                twoFactorEnabled: true,
                twoFactor: { select: { verified: true } },
              },
            });
            if (
              !operator?.systemAdmin ||
              !operator.twoFactorEnabled ||
              !operator.twoFactor?.verified
            ) {
              throw new APIError('UNAUTHORIZED', {
                message: 'Unable to sign in',
              });
            }
            // The password endpoint creates a temporary session before the plugin challenges it.
            // Only the session created after TOTP verification grants Backoffice access.
            return {
              data: {
                ...session,
                mfaVerified: context?.path === '/two-factor/verify-totp',
              },
            };
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
    },
    advanced: {
      cookiePrefix: 'schoolsoft-operator',
      useSecureCookies: origin.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-schoolsoft-client-ip'] },
    },
    rateLimit: { enabled: true, storage: 'secondary-storage' },
    plugins: [twoFactor({ twoFactorCookieMaxAge: 300 })],
  });
}

export const OPERATOR_AUTH = Symbol('OPERATOR_AUTH');
export type OperatorAuth = ReturnType<typeof createOperatorAuth>;
