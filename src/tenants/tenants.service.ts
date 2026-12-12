import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { Prisma } from '../generated/prisma/client.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import { canSendNotification } from './permissions.js';
import {
  createTenantInput,
  schoolSubdomain,
  tenantSlug,
} from './tenant-input.js';

@Injectable()
export class TenantsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(user: { id: string; emailVerified: boolean }, input: unknown) {
    if (this.config.EMAIL_MODE === 'resend' && !user.emailVerified) {
      throw new ForbiddenException(
        'Verify your email to create an organization',
      );
    }
    const result = createTenantInput.safeParse(input);
    if (!result.success)
      throw new BadRequestException('Enter a valid organization name and slug');
    const principal = await this.database.member.findFirst({
      where: { userId: user.id, role: 'principal' },
      select: { id: true },
    });
    if (principal)
      throw new ForbiddenException('Principals cannot register schools');
    const createdAt = new Date();
    try {
      return await this.database.organization.create({
        data: {
          id: randomUUID(),
          ...result.data,
          createdAt,
          members: {
            create: {
              id: randomUUID(),
              userId: user.id,
              role: 'owner',
              createdAt,
            },
          },
        },
        select: { id: true, slug: true, name: true },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('That organization slug is already in use');
      }
      throw error;
    }
  }

  async list(userId: string) {
    const memberships = await this.database.member.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            slug: true,
            name: true,
            school: { select: { subdomain: true } },
          },
        },
      },
    });
    return memberships.map(
      ({ organization: { school, ...organization }, role }) => ({
        ...organization,
        ...(school && { schoolSubdomain: school.subdomain }),
        role,
      }),
    );
  }

  async overview(userId: string, slug: string) {
    if (!tenantSlug.safeParse(slug).success)
      throw new NotFoundException('Organization not found');
    return this.overviewFor(userId, { slug });
  }

  async schoolSummary(subdomain: string) {
    if (!schoolSubdomain.safeParse(subdomain).success)
      throw new NotFoundException('School not found');
    const school = await this.database.school.findUnique({
      where: { subdomain },
      select: { subdomain: true, organization: { select: { name: true } } },
    });
    if (!school) throw new NotFoundException('School not found');
    return { name: school.organization.name, subdomain: school.subdomain };
  }

  async schoolOverview(userId: string, subdomain: string) {
    if (!schoolSubdomain.safeParse(subdomain).success)
      throw new NotFoundException('School not found');
    return this.overviewFor(userId, { school: { subdomain } });
  }

  private async overviewFor(
    userId: string,
    organization: Prisma.OrganizationWhereInput,
  ) {
    const membership = await this.database.member.findFirst({
      where: { userId, organization },
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            _count: { select: { members: true } },
          },
        },
      },
    });
    if (!membership) throw new NotFoundException('Organization not found');

    const { _count, ...organizationDetails } = membership.organization;
    return {
      organization: organizationDetails,
      role: membership.role,
      memberCount: _count.members,
      canSendNotification: canSendNotification(membership.role),
    };
  }
}
