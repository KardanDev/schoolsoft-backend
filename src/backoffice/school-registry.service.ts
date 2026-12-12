import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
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

export const directoryStatuses = [
  'all',
  'missing',
  'pending',
  'expired',
  'accepted',
  'revoked',
] as const;
export const directorySorts = ['name', 'name-desc', 'newest'] as const;
const directoryPageSize = 20;
const overviewInvitationLimit = 8;

const directoryInput = z.strictObject({
  q: z.string().trim().max(80).default(''),
  status: z.enum(directoryStatuses).default('all'),
  sort: z.enum(directorySorts).default('name'),
  page: z
    .string()
    .regex(/^[1-9]\d{0,4}$/)
    .transform(Number)
    .default(1),
});

const directoryFields = {
  id: true,
  subdomain: true,
  code: true,
  organization: { select: { name: true } },
  principalInvitation: { select: { status: true, expiresAt: true } },
} satisfies Prisma.SchoolSelect;

const directoryOrder: Record<
  (typeof directorySorts)[number],
  Prisma.SchoolOrderByWithRelationInput
> = {
  name: { organization: { name: 'asc' } },
  'name-desc': { organization: { name: 'desc' } },
  newest: { organization: { createdAt: 'desc' } },
};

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

  async directory(input: unknown) {
    const parsed = directoryInput.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException('Invalid school directory filters');

    const { q, status, sort, page: requestedPage } = parsed.data;
    const now = new Date();
    const pattern = {
      contains: q.replace(/[\\%_]/g, '\\$&'),
      mode: 'insensitive' as const,
    };
    const invitationFilters: Record<
      Exclude<typeof status, 'all'>,
      Prisma.SchoolWhereInput['principalInvitation']
    > = {
      missing: { is: null },
      pending: { is: { status: 'pending', expiresAt: { gt: now } } },
      expired: { is: { status: 'pending', expiresAt: { lte: now } } },
      accepted: { is: { status: 'accepted' } },
      revoked: { is: { status: 'revoked' } },
    };
    const where: Prisma.SchoolWhereInput = {
      ...(q && {
        OR: [
          { organization: { name: pattern } },
          { subdomain: pattern },
          { code: pattern },
        ],
      }),
      ...(status !== 'all' && {
        principalInvitation: invitationFilters[status],
      }),
    };

    return this.database.$transaction(
      async (db) => {
        const total = await db.school.count({ where });
        const page = Math.min(
          requestedPage,
          Math.max(1, Math.ceil(total / directoryPageSize)),
        );
        const schools = await db.school.findMany({
          where,
          orderBy: [directoryOrder[sort], { id: 'asc' }],
          skip: (page - 1) * directoryPageSize,
          take: directoryPageSize,
          select: directoryFields,
        });
        return {
          page,
          pageSize: directoryPageSize,
          total,
          schools: schools.map(
            ({ organization, principalInvitation, ...school }) => ({
              ...school,
              name: organization.name,
              principalStatus:
                principalInvitation?.status === 'pending' &&
                principalInvitation.expiresAt <= now
                  ? 'expired'
                  : (principalInvitation?.status ?? null),
            }),
          ),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async overview() {
    const pending = { status: 'pending', expiresAt: { gt: new Date() } };
    const [schools, pendingInvitations, activatedPrincipals, upcoming] =
      await this.database.$transaction(
        [
          this.database.school.count(),
          this.database.principalInvitation.count({ where: pending }),
          this.database.principalInvitation.count({
            where: { status: 'accepted' },
          }),
          this.database.principalInvitation.findMany({
            where: pending,
            orderBy: [{ expiresAt: 'asc' }, { schoolId: 'asc' }],
            take: overviewInvitationLimit,
            select: {
              schoolId: true,
              email: true,
              expiresAt: true,
              school: { select: { organization: { select: { name: true } } } },
            },
          }),
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    return {
      counts: { schools, pendingInvitations, activatedPrincipals },
      invitations: upcoming.map(({ schoolId, school, ...invitation }) => ({
        id: schoolId,
        name: school.organization.name,
        ...invitation,
      })),
    };
  }

  async detail(id: string) {
    const school = await this.database.school.findUnique({
      where: { id },
      select: schoolFields,
    });
    if (!school) throw new NotFoundException('School does not exist');
    return this.describe(school);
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
