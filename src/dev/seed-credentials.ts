import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import type { Prisma } from '../generated/prisma/client.js';

export async function seedCredential(
  db: Prisma.TransactionClient,
  input: {
    email: string;
    name: string;
    password: string;
    emailVerified: boolean;
    systemAdmin?: boolean;
  },
) {
  const { password, ...profile } = input;
  const hash = await hashPassword(password);
  const user = await db.user.upsert({
    where: { email: profile.email },
    update: { name: profile.name },
    create: { id: randomUUID(), ...profile },
  });
  if (Boolean(profile.systemAdmin) !== user.systemAdmin) {
    throw new Error(
      'Use a seed email with no existing account of a different role',
    );
  }
  await db.account.upsert({
    where: {
      providerId_accountId: { providerId: 'credential', accountId: user.id },
    },
    update: { password: hash },
    create: {
      id: randomUUID(),
      providerId: 'credential',
      accountId: user.id,
      userId: user.id,
      password: hash,
    },
  });
  return user;
}
