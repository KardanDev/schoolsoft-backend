import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import {
  Prisma,
  type PrincipalInvitation,
} from '../generated/prisma/client.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';
import {
  EMAIL_TRANSPORT,
  backofficeResendTransport,
  type EmailTransport,
} from '../notifications/email.service.js';
import { canonicalSchoolUrl } from '../tenants/school-url.js';

const invitationLifetime = 48 * 60 * 60 * 1000;
const activationUnavailable = 'This activation link is unavailable';
const invitationChanged = 'The principal invitation has changed';

const issueInput = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  locale: z.enum(['en', 'pt-PT']),
  resend: z.boolean().optional(),
});
const activationInput = z.strictObject({
  token: z.string(),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(12).max(128),
});
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

type InvitationSummary = Pick<
  PrincipalInvitation,
  'email' | 'status' | 'delivery' | 'expiresAt'
>;
type IssueResult = { invitation: InvitationSummary; previewUrl?: string };

function invitationSummary({
  email,
  status,
  delivery,
  expiresAt,
}: InvitationSummary): InvitationSummary {
  return { email, status, delivery, expiresAt };
}

function isActive(invitation: InvitationSummary) {
  return invitation.status === 'pending' && invitation.expiresAt > new Date();
}

@Injectable()
export class PrincipalInvitationsService {
  private readonly email: EmailTransport;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMAIL_TRANSPORT) email: EmailTransport,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {
    this.email =
      config.EMAIL_MODE === 'preview'
        ? (backofficeResendTransport(config) ?? email)
        : email;
  }

  async issue(
    actorId: string,
    schoolId: string,
    input: unknown,
  ): Promise<IssueResult> {
    const parsed = issueInput.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException(
        'Enter a valid invitation email and locale',
      );
    const { email, locale, resend } = parsed.data;
    const action = resend
      ? 'principal_invitation_resent'
      : 'principal_invitation_issued';

    const staged = await this.withOperatorAudit(actorId, schoolId, action, () =>
      this.database.$transaction(async (db) => {
        const school = await db.school.findUnique({
          where: { id: schoolId },
          select: { subdomain: true, organization: { select: { name: true } } },
        });
        if (!school) throw new NotFoundException('School not found');

        const current = await db.principalInvitation.findUnique({
          where: { schoolId },
        });
        if (current?.status === 'accepted')
          throw new ConflictException(
            'The principal invitation has been accepted',
          );
        if (
          await db.user.findUnique({ where: { email }, select: { id: true } })
        )
          throw new ConflictException(
            'An account already exists for this email',
          );
        if (current && isActive(current) && !resend) {
          if (current.email !== email)
            throw new ConflictException(invitationChanged);
          return { invitation: invitationSummary(current), deliveryPlan: null };
        }

        const token = randomBytes(32).toString('base64url');
        const tokenHash = this.digest(token);
        const data = {
          email,
          tokenHash,
          status: 'pending',
          delivery: 'pending',
          expiresAt: new Date(Date.now() + invitationLifetime),
        };
        const write = current
          ? await db.principalInvitation.updateMany({
              where: {
                schoolId,
                tokenHash: current.tokenHash,
                status: current.status,
              },
              data,
            })
          : await db.principalInvitation.createMany({
              data: { schoolId, ...data },
              skipDuplicates: true,
            });

        if (!write.count) {
          const winner = await db.principalInvitation.findUnique({
            where: { schoolId },
          });
          if (!resend && winner?.email === email && isActive(winner))
            return {
              invitation: invitationSummary(winner),
              deliveryPlan: null,
            };
          throw new ConflictException(invitationChanged);
        }

        await this.audit.record(db, {
          actorId,
          schoolId,
          action,
          outcome: 'success',
        });
        return {
          invitation: invitationSummary(data),
          deliveryPlan: { token, tokenHash, school },
        };
      }),
    );
    if (!staged.deliveryPlan) return { invitation: staged.invitation };

    const { token, tokenHash, school } = staged.deliveryPlan;
    const activationUrl = new URL('/activate', this.config.WEB_ORIGIN);
    activationUrl.hash = `token=${token}`;
    const schoolUrl = canonicalSchoolUrl(
      this.config.WEB_ORIGIN,
      school.subdomain,
    );
    const activationLink = activationUrl.toString();
    const schoolName = school.organization.name;
    const message =
      locale === 'pt-PT'
        ? {
            subject: 'Ative a sua conta de direção no SchoolSoft',
            text: `Foi convidado a ativar a sua conta de direção para ${schoolName}. A ligação expira em 48 horas.\n\nAtivar conta: ${activationLink}\n\nDepois de ativar a conta, inicie sessão em ${schoolUrl} com ${email}.`,
          }
        : {
            subject: 'Activate your SchoolSoft principal account',
            text: `You have been invited to activate your principal account for ${schoolName}. This link expires in 48 hours.\n\nActivate your account: ${activationLink}\n\nAfter activation, sign in at ${schoolUrl} with ${email}.`,
          };
    const delivery = await this.email
      .send({
        to: email,
        ...message,
        idempotencyKey: `schoolsoft-principal/${tokenHash}`,
      })
      .catch(() => 'failed' as const);

    return this.database.$transaction(async (db) => {
      await db.principalInvitation.updateMany({
        where: { schoolId, tokenHash },
        data: { delivery },
      });
      await this.audit.record(db, {
        actorId,
        schoolId,
        action: 'principal_invitation_delivered',
        outcome: delivery === 'failed' ? 'failure' : 'success',
      });
      const current = await db.principalInvitation.findUniqueOrThrow({
        where: { schoolId },
      });
      return {
        invitation: invitationSummary(current),
        ...(this.config.EMAIL_MODE === 'preview' &&
          delivery === 'preview' &&
          current.tokenHash === tokenHash &&
          isActive(current) && { previewUrl: activationLink }),
      };
    });
  }

  async revoke(actorId: string, schoolId: string) {
    const action = 'principal_invitation_revoked';
    return this.withOperatorAudit(actorId, schoolId, action, () =>
      this.database.$transaction(async (db) => {
        const current = await db.principalInvitation.findUnique({
          where: { schoolId },
        });
        if (!current)
          throw new NotFoundException('Principal invitation not found');
        if (current.status === 'revoked')
          return { invitation: invitationSummary(current) };
        if (current.status === 'accepted')
          throw new ConflictException(
            'The principal invitation has been accepted',
          );

        const write = await db.principalInvitation.updateMany({
          where: {
            schoolId,
            tokenHash: current.tokenHash,
            status: current.status,
          },
          data: { status: 'revoked' },
        });
        if (!write.count) {
          const winner = await db.principalInvitation.findUnique({
            where: { schoolId },
          });
          if (
            winner?.tokenHash === current.tokenHash &&
            winner.status === 'revoked'
          )
            return { invitation: invitationSummary(winner) };
          throw new ConflictException(invitationChanged);
        }

        await this.audit.record(db, {
          actorId,
          schoolId,
          action,
          outcome: 'success',
        });
        return {
          invitation: { ...invitationSummary(current), status: 'revoked' },
        };
      }),
    );
  }

  async checkActivationRate(
    forwardedIp: string | undefined,
    remoteAddress: string | undefined,
  ) {
    // The gateway authenticates forwarded headers on hosted requests.
    const ip = this.config.API_GATEWAY_KEY ? forwardedIp : remoteAddress;
    if (!ip || !isIP(ip))
      throw new BadRequestException('Client address is unavailable');
    let allowed: boolean;
    try {
      allowed = await this.redis.allowActivationAttempt(ip);
    } catch {
      throw new ServiceUnavailableException(
        'Activation is temporarily unavailable',
      );
    }
    if (!allowed)
      throw new HttpException(
        'Too many activation attempts',
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  async activate(input: unknown) {
    const parsed = activationInput.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException(
        'Enter a name and a password of 12 to 128 characters',
      );
    const { token, name, password } = parsed.data;
    if (!tokenPattern.test(token))
      throw new NotFoundException(activationUnavailable);

    const tokenHash = this.digest(token);
    const invitation = await this.database.principalInvitation.findUnique({
      where: { tokenHash },
      include: { school: { select: { subdomain: true } } },
    });
    if (!invitation) throw new NotFoundException(activationUnavailable);

    const { schoolId } = invitation;
    const action = 'principal_activated';
    try {
      if (!isActive(invitation))
        throw new NotFoundException(activationUnavailable);
      const passwordHash = await hashPassword(password);
      await this.database.$transaction(async (db) => {
        const now = new Date();
        const write = await db.principalInvitation.updateMany({
          where: {
            schoolId,
            tokenHash,
            status: 'pending',
            expiresAt: { gt: now },
          },
          data: { status: 'accepted', acceptedAt: now },
        });
        if (!write.count) throw new NotFoundException(activationUnavailable);

        const userId = randomUUID();
        await db.user.create({
          data: {
            id: userId,
            email: invitation.email,
            name,
            emailVerified: true,
          },
          select: { id: true },
        });
        await db.account.create({
          data: {
            id: randomUUID(),
            userId,
            accountId: userId,
            providerId: 'credential',
            password: passwordHash,
          },
          select: { id: true },
        });
        await db.member.create({
          data: {
            id: randomUUID(),
            organizationId: schoolId,
            userId,
            role: 'principal',
            createdAt: now,
          },
          select: { id: true },
        });
        await this.audit.record(db, {
          actorId: userId,
          schoolId,
          action,
          outcome: 'success',
        });
      });
    } catch (error) {
      await this.audit.record(this.database, {
        actorId: null,
        schoolId,
        action,
        outcome: 'failure',
      });
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException(activationUnavailable);
      throw error;
    }
    return {
      schoolUrl: canonicalSchoolUrl(
        this.config.WEB_ORIGIN,
        invitation.school.subdomain,
      ),
    };
  }

  private digest(token: string) {
    return createHmac('sha256', this.config.BETTER_AUTH_SECRET)
      .update('schoolsoft:principal-activation:')
      .update(token)
      .digest('hex');
  }

  private async withOperatorAudit<T>(
    actorId: string,
    schoolId: string,
    action: string,
    operation: () => Promise<T>,
  ) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ConflictException)
        await this.audit.record(this.database, {
          actorId,
          schoolId,
          action,
          outcome: 'failure',
        });
      throw error;
    }
  }
}
