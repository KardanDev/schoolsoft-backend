import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class AuditService {
  async record(
    db: Pick<Prisma.TransactionClient, 'auditEvent'>,
    {
      actorId,
      schoolId,
      action,
      outcome,
    }: {
      actorId: string | null;
      schoolId: string;
      action: string;
      outcome: 'success' | 'failure';
    },
  ) {
    await db.auditEvent.create({
      data: { actorId, schoolId, action, outcome },
    });
  }
}
