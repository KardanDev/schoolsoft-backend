import { randomUUID } from 'node:crypto';
import { symmetricEncrypt } from 'better-auth/crypto';
import { z } from 'zod';
import { createOperatorAuth } from '../backoffice/operator-auth.js';
import { readConfig } from '../config.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';
import { seedCredential } from './seed-credentials.js';

const schema = z.object({
  SCHOOLSOFT_SEED_CLIENT_EMAIL: z.email().toLowerCase(),
  SCHOOLSOFT_SEED_CLIENT_NAME: z.string().trim().min(1).max(100),
  SCHOOLSOFT_SEED_CLIENT_PASSWORD: z.string().min(12).max(128),
  SCHOOLSOFT_SEED_SCHOOL_NAME: z.string().trim().min(1).max(100).optional(),
  SCHOOLSOFT_SEED_SCHOOL_SLUG: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(60)
    .optional(),
  SCHOOLSOFT_SEED_OPERATOR_EMAIL: z.email().toLowerCase().optional(),
  SCHOOLSOFT_SEED_OPERATOR_NAME: z.string().trim().min(1).max(100).optional(),
  SCHOOLSOFT_SEED_OPERATOR_PASSWORD: z.string().min(12).max(128).optional(),
  SCHOOLSOFT_SEED_OPERATOR_TOTP: z
    .string()
    .regex(/^(?:[A-Z2-7]{8}){4,10}$/)
    .optional(),
});

async function seed() {
  const config = readConfig();
  const target = new URL(config.DATABASE_URL);
  if (
    !['development', 'test'].includes(config.APP_ENV) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
    target.searchParams.has('host') ||
    config.EMAIL_MODE !== 'preview'
  ) {
    throw new Error('Seeding requires local PostgreSQL and preview email mode');
  }
  const result = schema.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid seed settings: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  const {
    SCHOOLSOFT_SEED_CLIENT_EMAIL: email,
    SCHOOLSOFT_SEED_CLIENT_NAME: name,
    SCHOOLSOFT_SEED_CLIENT_PASSWORD: password,
    SCHOOLSOFT_SEED_SCHOOL_NAME: schoolName,
    SCHOOLSOFT_SEED_SCHOOL_SLUG: schoolSlug,
    SCHOOLSOFT_SEED_OPERATOR_EMAIL: operatorEmail,
    SCHOOLSOFT_SEED_OPERATOR_NAME: operatorName,
    SCHOOLSOFT_SEED_OPERATOR_PASSWORD: operatorPassword,
    SCHOOLSOFT_SEED_OPERATOR_TOTP: operatorTotp,
  } = result.data;
  if (Boolean(schoolName) !== Boolean(schoolSlug)) {
    throw new Error('Supply both the local school name and slug');
  }
  const database = new DatabaseService(config);
  try {
    const operatorAuth =
      operatorEmail &&
      createOperatorAuth(config, database, new RedisService(config));
    if (
      [operatorEmail, operatorName, operatorPassword, operatorTotp].some(
        Boolean,
      )
    ) {
      if (
        !operatorEmail ||
        !operatorName ||
        !operatorPassword ||
        !operatorTotp ||
        !operatorAuth ||
        operatorEmail === email
      ) {
        throw new Error(
          'Supply all Backoffice seed values, a distinct operator email, and Backoffice auth configuration',
        );
      }
      const { secretConfig: key } = await operatorAuth.$context;
      const secret = await symmetricEncrypt({
        key,
        data: `base32:${operatorTotp}`,
      });
      const backupCodes = await symmetricEncrypt({ key, data: '[]' });
      await database.$transaction(async (db) => {
        const operator = await seedCredential(db, {
          email: operatorEmail,
          name: operatorName,
          password: operatorPassword,
          emailVerified: true,
          systemAdmin: true,
        });
        await db.user.update({
          where: { id: operator.id },
          data: { twoFactorEnabled: true },
        });
        await db.twoFactor.upsert({
          where: { userId: operator.id },
          update: {
            secret,
            backupCodes,
            verified: true,
            failedVerificationCount: 0,
            lockedUntil: null,
          },
          create: {
            id: randomUUID(),
            userId: operator.id,
            secret,
            backupCodes,
          },
        });
      });
    }
    await database.$transaction(async (db) => {
      const user = await seedCredential(db, {
        email,
        name,
        password,
        emailVerified: true,
      });
      if (schoolName && schoolSlug) {
        const school = await db.organization.upsert({
          where: { slug: schoolSlug },
          update: {},
          create: {
            id: randomUUID(),
            name: schoolName,
            slug: schoolSlug,
            createdAt: new Date(),
          },
        });
        await db.member.upsert({
          where: {
            organizationId_userId: {
              organizationId: school.id,
              userId: user.id,
            },
          },
          update: {},
          create: {
            id: randomUUID(),
            organizationId: school.id,
            userId: user.id,
            role: 'member',
            createdAt: new Date(),
          },
        });
      }
    });
    console.log('SchoolSoft seed records are ready.');
  } finally {
    await database.$disconnect();
  }
}

await seed();
