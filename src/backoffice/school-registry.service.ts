import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { Prisma } from '../generated/prisma/client.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import {
  createTenantInput,
  reservedSchoolLabels,
} from '../tenants/tenant-input.js';
import { canonicalSchoolUrl } from '../tenants/school-url.js';

export const schoolProfileInput = createTenantInput.extend({
  slug: createTenantInput.shape.slug.refine(
    (slug) => !reservedSchoolLabels.has(slug),
  ),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,18}[A-Z0-9]$/),
  curricula: z
    .array(z.enum(['south-african', 'cambridge']))
    .min(1)
    .max(2)
    .refine((values) => new Set(values).size === values.length),
});

const schoolFields = {
  id: true,
  subdomain: true,
  code: true,
  curricula: true,
  organization: { select: { name: true } },
  principalInvitation: {
    select: { email: true, status: true, delivery: true, expiresAt: true },
  },
} satisfies Prisma.SchoolSelect;

@Injectable()
export class SchoolRegistryService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list() {
    const schools = await this.database.school.findMany({
      orderBy: [{ organization: { name: 'asc' } }, { id: 'asc' }],
      select: schoolFields,
    });
    const now = new Date();
    return {
      schools: schools.map((school) => this.describe(school)),
      counts: {
        schools: schools.length,
        pendingInvitations: schools.filter(
          ({ principalInvitation }) =>
            principalInvitation?.status === 'pending' &&
            principalInvitation.expiresAt > now,
        ).length,
        activatedPrincipals: schools.filter(
          ({ principalInvitation }) =>
            principalInvitation?.status === 'accepted',
        ).length,
      },
    };
  }

  async create(actorId: string, input: unknown) {
    const parsed = schoolProfileInput.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException('Invalid school profile');
    const { name, slug, code } = parsed.data;
    const curricula = parsed.data.curricula.toSorted();
    try {
      const school = await this.database.$transaction(async (db) => {
        const id = randomUUID();
        // The school identity trigger creates the paired row in this transaction.
        await db.organization.create({
          data: { id, name, slug, createdAt: new Date() },
        });
        const record = await db.school.update({
          where: { id },
          data: { code, curricula },
          select: schoolFields,
        });
        await this.audit.record(db, {
          actorId,
          schoolId: id,
          action: 'school.create',
          outcome: 'success',
        });
        return record;
      });
      return this.describe(school);
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }
      const existing = await this.database.school.findUnique({
        where: { subdomain: slug },
        select: schoolFields,
      });
      if (
        existing?.code === code &&
        existing.organization.name === name &&
        existing.curricula.toSorted().join(',') === curricula.join(',')
      ) {
        return this.describe(existing);
      }
      throw new ConflictException(
        'The school code or address is already reserved',
      );
    }
  }

  private describe({
    organization,
    principalInvitation,
    ...school
  }: Prisma.SchoolGetPayload<{ select: typeof schoolFields }>) {
    return {
      ...school,
      name: organization.name,
      principal: principalInvitation,
      schoolUrl: canonicalSchoolUrl(this.config.WEB_ORIGIN, school.subdomain),
    };
  }
}
