import { createHmac } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import type { AppConfig } from '../config.js';
import type { DatabaseService } from '../infrastructure/database.service.js';
import type { RedisService } from '../infrastructure/redis.service.js';
import type { EmailTransport } from '../notifications/email.service.js';
import { operatorEmailTransport } from './operator-email.js';

export const operatorAuthPath = '/api/operator-auth';
const sendCodePath = '/two-factor/send-otp';
const verifyCodePath = '/two-factor/verify-otp';
const codeLifetimeMinutes = 3;
export const operatorAuthRoutes = [
  '/sign-in/email',
  sendCodePath,
  verifyCodePath,
  '/sign-out',
] as const;

export function createOperatorAuth(
  config: AppConfig,
  database: DatabaseService,
  redis: RedisService,
  email: EmailTransport,
) {
  const { BACKOFFICE_ORIGIN: origin, BACKOFFICE_AUTH_SECRET: secret } = config;
  if (!origin || !secret) return null;
  const transport = operatorEmailTransport(config, email);
  const deliveryFailures = new WeakSet<object>();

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
    // Better Auth restores an email code with its attempt count after an incorrect entry.
    verification: { storeInDatabase: true },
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
              },
            });
            if (!operator?.systemAdmin || !operator.twoFactorEnabled) {
              throw new APIError('UNAUTHORIZED', {
                message: 'Unable to sign in',
              });
            }
            // The password endpoint creates a temporary session before the plugin challenges it.
            // Only the session created after verifying an emailed code grants Backoffice access.
            return {
              data: {
                ...session,
                mfaVerified: context?.path === verifyCodePath,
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
    rateLimit: {
      enabled: true,
      storage: 'secondary-storage',
      customRules: { [sendCodePath]: { window: 60, max: 3 } },
    },
    hooks: {
      after: createAuthMiddleware(async (context) => {
        // Better Auth awaits the mail callback but absorbs asynchronous delivery failures.
        if (
          context.path === sendCodePath &&
          deliveryFailures.has(context.context)
        ) {
          throw new APIError('SERVICE_UNAVAILABLE', {
            message: 'Unable to send the Backoffice sign-in code',
          });
        }
      }),
    },
    plugins: [
      twoFactor({
        twoFactorCookieMaxAge: codeLifetimeMinutes * 60,
        totpOptions: { disable: true },
        otpOptions: {
          period: codeLifetimeMinutes,
          allowedAttempts: 5,
          storeOTP: {
            hash: async (value) =>
              createHmac('sha256', secret).update(value).digest('base64url'),
          },
          async sendOTP({ user, otp }, context) {
            try {
              await transport.send({
                to: user.email,
                subject: 'Your SchoolSoft Backoffice sign-in code',
                text: `Your sign-in code is ${otp}. It expires in ${codeLifetimeMinutes} minutes.`,
              });
            } catch {
              if (context) deliveryFailures.add(context.context);
            }
          },
        },
      }),
    ],
  });
}

export const OPERATOR_AUTH = Symbol('OPERATOR_AUTH');
export type OperatorAuth = ReturnType<typeof createOperatorAuth>;
