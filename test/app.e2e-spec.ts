import { randomUUID } from 'node:crypto';
import { seedCredential } from '../src/dev/seed-credentials.js';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap.js';
import { readConfig } from '../src/config.js';
import { DatabaseService } from '../src/infrastructure/database.service.js';
import type { Email } from '../src/notifications/email.service.js';

const id = randomUUID().slice(0, 12);
const ownerEmail = `owner-${id}@example.com`;
const memberEmail = `member-${id}@example.com`;
const backofficeEmail = `operator-${id}@example.test`;
const clientEmail = `client-${id}@example.test`;
const principalEmail = `principal-${id}@example.test`;
const north = `north-${id}`;
const south = `south-${id}`;
const registeredSchool = `registered-${id}`;
const origin = 'http://localhost:3000';
const operatorOrigin = 'http://admin.localhost:3001';
const gateway = 'e2e-gateway-value-do-not-use-in-production';
const password = 'test-password-strong-enough';
const sent: Email[] = [];
let rejectNextBackofficeEmail = false;
let rejectNextPrincipalEmail = false;
const config = readConfig({
  ...process.env,
  APP_ENV: 'test',
  WEB_ORIGIN: origin,
  BACKOFFICE_ORIGIN: operatorOrigin,
  BACKOFFICE_AUTH_SECRET:
    'test-only-operator-secret-with-more-than-32-characters',
  API_GATEWAY_KEY: gateway,
  BETTER_AUTH_SECRET: 'test-only-secret-with-more-than-32-characters',
  EMAIL_MODE: 'resend',
  EMAIL_FROM: 'SchoolSoft <notifications@example.com>',
  RESEND_API_KEY: 'unused-test-key',
});

describe('SchoolSoft API', () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    app = await createApp(config, {
      async send(email) {
        if (email.to === principalEmail && rejectNextPrincipalEmail) {
          rejectNextPrincipalEmail = false;
          throw new Error('Test invitation delivery failure');
        }
        if (email.to === backofficeEmail && rejectNextBackofficeEmail) {
          rejectNextBackofficeEmail = false;
          throw new Error('Test delivery failure');
        }
        sent.push(email);
        return 'sent';
      },
    });
    await app.init();
    db = app.get(DatabaseService);
    await request(app.getHttpServer())
      .get('/health/ready')
      .retry(3)
      .expect(200);
  });

  afterAll(async () => {
    if (db) {
      await db.organization.deleteMany({
        where: { slug: { in: [north, south, registeredSchool] } },
      });
      await db.user.deleteMany({
        where: {
          email: {
            in: [
              ownerEmail,
              memberEmail,
              backofficeEmail,
              clientEmail,
              principalEmail,
            ],
          },
        },
      });
    }
    await app?.close();
  });

  function headers(test: request.Test, ip: string, cookie?: string) {
    test
      .set('x-schoolsoft-gateway', gateway)
      .set('x-schoolsoft-client-ip', ip)
      .set('origin', origin);
    if (cookie) test.set('cookie', cookie);
    return test;
  }

  async function verifyAndSignIn(email: string, ip: string) {
    const http = request(app.getHttpServer());
    await db.$transaction((transaction) =>
      seedCredential(transaction, {
        email,
        name: 'SchoolSoft tester',
        password,
        emailVerified: false,
      }),
    );
    await headers(http.post('/api/auth/sign-in/email'), ip)
      .send({ email, password })
      .expect(403);
    const verification = sent.find((message) => message.to === email);
    expect(verification?.subject).toBe('Verify your SchoolSoft email');

    const url = new URL(verification!.text.trim().split('\n').at(-1)!);
    expect(url.origin).toBe(origin);
    await headers(http.get(url.pathname + url.search), ip).expect(302);

    const response = await headers(http.post('/api/auth/sign-in/email'), ip)
      .send({ email, password })
      .expect(200);
    const setCookie = response.headers['set-cookie'] as unknown as string[];
    expect(setCookie[0]).toContain('HttpOnly');
    return setCookie.map((value) => value.split(';')[0]).join('; ');
  }

  async function verifyPrincipalOnboarding(
    operator: ReturnType<typeof request.agent>,
    schoolId: string,
  ) {
    const http = request(app.getHttpServer());
    const invitationPath = `/v1/backoffice/schools/${schoolId}/principal`;
    const createInvitation = (resend = false, email = principalEmail) =>
      headers(operator.post(`${invitationPath}/invitation`), '192.0.2.130')
        .set('origin', operatorOrigin)
        .send({ email, locale: 'pt-PT', resend });
    const linkToken = () => {
      const email = sent
        .filter((message) => message.to === principalEmail)
        .at(-1);
      const link = email?.text.match(
        /https?:\/\/[^\s]+\/activate#token=([\w-]{43})/,
      );
      expect(link?.[1]).toBeDefined();
      expect(email?.text).toContain(`${origin}/s/${registeredSchool}`);
      return link![1];
    };
    const activate = (token: string, extra = {}) =>
      headers(http.post('/v1/activation/principal'), '192.0.2.187').send({
        token,
        name: 'Invited Principal',
        password,
        ...extra,
      });

    await headers(http.post(`${invitationPath}/invitation`), '192.0.2.188')
      .send({ email: principalEmail, locale: 'en' })
      .expect(401);
    await createInvitation(false, clientEmail).expect(409);
    rejectNextPrincipalEmail = true;
    const failed = await createInvitation().expect(200);
    expect(failed.body.invitation.delivery).toBe('failed');
    await createInvitation().expect(200, failed.body);
    expect(sent.some(({ to }) => to === principalEmail)).toBe(false);

    const delivered = await createInvitation(true).expect(200);
    expect(delivered.body.invitation.delivery).toBe('sent');
    expect(delivered.body.previewUrl).toBeUndefined();
    const expired = linkToken();
    await db.principalInvitation.update({
      where: { schoolId },
      data: { expiresAt: new Date(0) },
    });
    await activate(expired).expect(404);
    await createInvitation(true).expect(200);
    const revoked = linkToken();
    expect(revoked).not.toBe(expired);
    await headers(operator.post(`${invitationPath}/revoke`), '192.0.2.130')
      .set('origin', operatorOrigin)
      .send({})
      .expect(200);
    await activate(revoked).expect(404);

    await createInvitation().expect(200);
    const valid = linkToken();
    const persisted = await db.principalInvitation.findUniqueOrThrow({
      where: { schoolId },
    });
    expect(persisted.tokenHash).not.toBe(valid);
    await activate(valid, { role: 'owner' }).expect(400);
    await http
      .post('/v1/activation/principal')
      .send({ token: valid })
      .expect(401);
    const activations = await Promise.all([activate(valid), activate(valid)]);
    expect(
      activations
        .map(({ status }) => status)
        .toSorted((left, right) => left - right),
    ).toEqual([200, 404]);
    expect(activations.find(({ status }) => status === 200)?.body).toEqual({
      schoolUrl: `${origin}/s/${registeredSchool}`,
    });

    const principal = await db.user.findUniqueOrThrow({
      where: { email: principalEmail },
    });
    expect(principal.emailVerified).toBe(true);
    const signIn = await headers(
      http.post('/api/auth/sign-in/email'),
      '192.0.2.189',
    )
      .send({ email: principalEmail, password })
      .expect(200);
    const cookie = (signIn.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ');
    const overview = await headers(
      http.get(`/v1/schools/${registeredSchool}/overview`),
      '192.0.2.189',
      cookie,
    ).expect(200);
    expect(overview.body).toMatchObject({
      role: 'principal',
      canSendNotification: false,
    });
    await headers(
      http.post(`/v1/schools/${registeredSchool}/notifications/test`),
      '192.0.2.189',
      cookie,
    ).expect(403);
    await headers(http.post('/v1/organizations'), '192.0.2.189', cookie)
      .send({ name: 'Denied registration', slug: `denied-${id}` })
      .expect(403);
    await headers(
      http.get('/v1/backoffice/schools'),
      '192.0.2.189',
      cookie,
    ).expect(401);
    const audit = await db.auditEvent.findMany({
      where: { schoolId, action: 'principal_activated', outcome: 'success' },
      select: { actorId: true },
    });
    expect(audit).toEqual([{ actorId: principal.id }]);
  }

  async function verifySchoolDirectory(
    browser: ReturnType<typeof request.agent>,
  ) {
    const prefix = `Registry ${id}`;
    const slugPrefix = `registry-${id}-`;
    const fixtures = Array.from({ length: 1_000 }, (_, index) => {
      const key = String(index).padStart(4, '0');
      return {
        id: randomUUID(),
        name: `${prefix} ${key}${index === 999 ? '%' : ''}`,
        slug: `${slugPrefix}${key}`,
        createdAt: new Date(1_700_000_000_000 + index * 1_000),
      };
    });
    await db.organization.createMany({ data: fixtures });
    try {
      const code = `CODE-${id.toUpperCase()}`;
      await db.school.update({
        where: { id: fixtures[25].id },
        data: { code },
      });
      const now = Date.now();
      await db.principalInvitation.createMany({
        data: fixtures.slice(0, 12).map(({ id: schoolId }, index) => ({
          schoolId,
          email: `directory-${id}-${index}@example.test`,
          tokenHash: randomUUID(),
          status:
            index === 10 ? 'accepted' : index === 11 ? 'revoked' : 'pending',
          expiresAt: new Date(
            now + (index === 9 ? -60_000 : 60_000 + index * 1_000),
          ),
        })),
      });

      const get = (path: string) =>
        headers(
          browser.get(`/v1/backoffice/schools${path}`),
          '192.0.2.130',
        ).set('origin', operatorOrigin);
      const started = performance.now();
      const first = await get('/directory')
        .query({ q: prefix.toLowerCase() })
        .expect(200);
      const firstPageMs = performance.now() - started;
      expect(first.body).toMatchObject({ total: 1_000, page: 1, pageSize: 20 });
      expect(
        first.body.schools.map(({ id: schoolId }: { id: string }) => schoolId),
      ).toEqual(fixtures.slice(0, 20).map(({ id: schoolId }) => schoolId));

      const lastStarted = performance.now();
      const last = await get('/directory')
        .query({ q: prefix, page: 500 })
        .expect(200);
      const lastPageMs = performance.now() - lastStarted;
      expect(last.body).toMatchObject({ total: 1_000, page: 50, pageSize: 20 });
      expect(last.body.schools[0].id).toBe(fixtures[980].id);

      const reverse = await get('/directory')
        .query({ q: prefix, sort: 'name-desc', page: 2 })
        .expect(200);
      expect(reverse.body.schools[0].id).toBe(fixtures[979].id);
      const newest = await get('/directory')
        .query({ q: prefix, sort: 'newest' })
        .expect(200);
      expect(newest.body.schools[0].id).toBe(fixtures[999].id);
      const byCode = await get('/directory')
        .query({ q: code.toLowerCase() })
        .expect(200);
      expect(byCode.body.schools).toMatchObject([
        { id: fixtures[25].id, code },
      ]);
      const bySlug = await get('/directory')
        .query({ q: fixtures[123].slug })
        .expect(200);
      expect(bySlug.body.schools).toMatchObject([{ id: fixtures[123].id }]);
      const literal = await get('/directory').query({ q: '%' }).expect(200);
      expect(literal.body.schools).toContainEqual(
        expect.objectContaining({ id: fixtures[999].id }),
      );
      expect(literal.body.total).toBeLessThan(1_000);
      const expired = await get('/directory')
        .query({ q: prefix, status: 'expired' })
        .expect(200);
      expect(expired.body.schools).toMatchObject([
        { id: fixtures[9].id, principalStatus: 'expired' },
      ]);
      const pending = await get('/directory')
        .query({ q: prefix, status: 'pending' })
        .expect(200);
      expect(pending.body.total).toBe(9);
      await get('/directory').query({ page: '0', status: 'bogus' }).expect(400);
      await get('/directory')
        .query({ q: ['one', 'two'] })
        .expect(400);

      const detail = await get(`/${fixtures[999].id}`).expect(200);
      expect(detail.body).toMatchObject({
        id: fixtures[999].id,
        name: fixtures[999].name,
      });
      await get(`/${randomUUID()}`).expect(404);
      const overview = await get('/overview').expect(200);
      expect(overview.body.counts).toMatchObject({
        schools: await db.school.count(),
        pendingInvitations: expect.any(Number),
        activatedPrincipals: expect.any(Number),
      });
      expect(overview.body.counts.pendingInvitations).toBeGreaterThanOrEqual(9);
      expect(overview.body.invitations).toHaveLength(8);
      expect(
        overview.body.invitations.map(
          ({ expiresAt }: { expiresAt: string }) => expiresAt,
        ),
      ).toEqual(
        overview.body.invitations
          .map(({ expiresAt }: { expiresAt: string }) => expiresAt)
          .toSorted(),
      );
      console.log(
        `School directory (1,000 seeded): first page ${firstPageMs.toFixed(0)} ms, final page ${lastPageMs.toFixed(0)} ms`,
      );
    } finally {
      await db.organization.deleteMany({
        where: { slug: { startsWith: slugPrefix } },
      });
    }
  }

  it('allows readiness and keeps the API behind the gateway and user session', async () => {
    const http = request(app.getHttpServer());
    await http.get('/health/live').expect(200, { status: 'ok' });
    await http
      .get('/v1/workspace')
      .expect('Cache-Control', 'private, no-store')
      .expect(401);
    await headers(http.get('/v1/workspace'), '192.0.2.1').expect(200, {
      viewer: null,
      allowSignup: false,
      requireVerification: true,
    });
    await headers(http.get('/v1/organizations'), '192.0.2.1').expect(401);
    const rejectedEmail = 'signup-rejected@example.test';
    await headers(http.post('/api/auth/sign-up/email'), '192.0.2.1')
      .send({ name: 'Blocked registration', email: rejectedEmail, password })
      .expect(404);
    expect(
      await db.user.findUnique({ where: { email: rejectedEmail } }),
    ).toBeNull();
  });

  it('isolates operator sessions and requires an emailed code for Backoffice access', async () => {
    const operator = await db.$transaction(async (tx) => {
      await seedCredential(tx, {
        email: clientEmail,
        name: 'Browser member',
        password,
        emailVerified: true,
      });
      const user = await seedCredential(tx, {
        email: backofficeEmail,
        name: 'Browser operator',
        password,
        emailVerified: true,
        systemAdmin: true,
      });
      await tx.user.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true },
      });
      return user;
    });
    const server = request(app.getHttpServer());
    const browser = request.agent(app.getHttpServer());
    const prepare = (test: request.Test) =>
      headers(test, '192.0.2.130').set('origin', operatorOrigin);
    await server
      .post('/api/operator-auth/sign-in/email')
      .set('origin', operatorOrigin)
      .expect(401);
    await headers(
      server.post('/api/operator-auth/sign-in/email'),
      '192.0.2.2',
    ).expect(403);
    await prepare(server.post('/api/operator-auth/two-factor/disable')).expect(
      404,
    );
    await prepare(server.get('/v1/backoffice/session')).expect(401);
    await prepare(server.post('/api/operator-auth/two-factor/send-otp'))
      .send({})
      .expect(401);
    await prepare(server.post('/api/operator-auth/two-factor/verify-totp'))
      .send({})
      .expect(404);
    await prepare(server.post('/api/operator-auth/sign-in/email'))
      .send({ email: clientEmail, password })
      .expect(401);
    const schoolSession = await headers(
      server.post('/api/auth/sign-in/email'),
      '192.0.2.132',
    )
      .send({ email: clientEmail, password })
      .expect(200);
    const schoolCookie = (
      schoolSession.headers['set-cookie'] as unknown as string[]
    )
      .map((value) => value.split(';')[0])
      .join('; ');
    await prepare(server.get('/v1/backoffice/session'))
      .set('cookie', schoolCookie)
      .expect(401);
    await prepare(server.get('/v1/backoffice/schools'))
      .set('cookie', schoolCookie)
      .expect(401);
    for (const path of ['directory', 'overview', 'unavailable']) {
      await prepare(server.get(`/v1/backoffice/schools/${path}`))
        .set('cookie', schoolCookie)
        .expect(401);
    }
    await headers(server.post('/api/auth/sign-in/email'), '192.0.2.132')
      .send({ email: backofficeEmail, password })
      .expect(401);

    const challenge = await prepare(
      browser.post('/api/operator-auth/sign-in/email'),
    )
      .send({ email: backofficeEmail, password })
      .expect(200);
    expect(challenge.body).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ['otp'],
    });
    await prepare(browser.get('/v1/backoffice/session')).expect(401);
    await prepare(browser.post('/v1/backoffice/schools')).send({}).expect(401);
    rejectNextBackofficeEmail = true;
    await prepare(browser.post('/api/operator-auth/two-factor/send-otp'))
      .send({})
      .expect(503);
    expect(sent.some((message) => message.to === backofficeEmail)).toBe(false);
    await prepare(browser.post('/api/operator-auth/two-factor/send-otp'))
      .send({})
      .expect(200);
    const message = sent.find((email) => email.to === backofficeEmail);
    expect(message?.subject).toBe('Your SchoolSoft Backoffice sign-in code');
    const code = message?.text.match(/Your sign-in code is (\d{6})\./)?.[1];
    expect(code).toBeDefined();
    await prepare(browser.post('/api/operator-auth/two-factor/verify-otp'))
      .send({ code: code === '000000' ? '999999' : '000000' })
      .expect(401);
    await prepare(browser.post('/api/operator-auth/two-factor/verify-otp'))
      .send({ code })
      .expect(200);
    await prepare(browser.get('/v1/backoffice/session')).expect(200, {
      id: operator.id,
      name: operator.name,
      email: operator.email,
    });
    const profile = {
      name: 'Registered School',
      slug: registeredSchool,
      code: id.toUpperCase(),
      curricula: ['south-african', 'cambridge'],
    };
    const registration = await prepare(browser.post('/v1/backoffice/schools'))
      .send(profile)
      .expect(201);
    const schoolId = registration.body.id as string;
    expect(registration.body).toMatchObject({
      name: profile.name,
      schoolUrl: `${origin}/s/${registeredSchool}`,
      code: profile.code,
      curricula: ['cambridge', 'south-african'],
    });
    await prepare(browser.post('/v1/backoffice/schools'))
      .send(profile)
      .expect(201, registration.body);
    await prepare(browser.post('/v1/backoffice/schools'))
      .send({ ...profile, name: 'Different name' })
      .expect(409);
    const registrations = await prepare(
      browser.get('/v1/backoffice/schools'),
    ).expect(200);
    expect(registrations.body.schools).toContainEqual(registration.body);
    expect(
      await db.auditEvent.findMany({
        where: { schoolId, action: 'school.create' },
        select: { actorId: true, outcome: true },
      }),
    ).toEqual([{ actorId: operator.id, outcome: 'success' }]);
    await verifyPrincipalOnboarding(browser, schoolId);
    await verifySchoolDirectory(browser);
    await headers(browser.get('/v1/workspace'), '192.0.2.132').expect(200, {
      viewer: null,
      allowSignup: false,
      requireVerification: true,
    });

    await prepare(browser.post('/api/operator-auth/sign-out'))
      .send({})
      .expect(200);
    await prepare(browser.get('/v1/backoffice/session')).expect(401);
    await prepare(browser.post('/api/operator-auth/two-factor/verify-otp'))
      .send({ code })
      .expect(401);
  });

  it('serves the reference in development without making application routes public', async () => {
    const dev = await createApp({ ...config, APP_ENV: 'development' });
    try {
      await dev.init();
      const http = request(dev.getHttpServer());
      await http
        .get('/docs')
        .expect('Content-Type', /html/)
        .expect(200, /openapi\.json/);
      const document = await http.get('/openapi.json').expect(200);
      expect(document.body).toMatchObject({
        info: { title: 'SchoolSoft API' },
        paths: { '/v1/workspace': { get: { summary: expect.any(String) } } },
      });
      await http.post('/docs').expect(401);
      await http.get('/docs/other').expect(401);
      await http.get('/v1/workspace').expect(401);
    } finally {
      await dev.close();
    }
  });

  it('does not mount reference routes in production', async () => {
    const production = await createApp({
      ...config,
      APP_ENV: 'production',
      WEB_ORIGIN: 'https://schoolsoft.example',
    });
    try {
      await production.init();
      const http = request(production.getHttpServer());
      await http.get('/docs').expect(401);
      await http.get('/docs').set('x-schoolsoft-gateway', gateway).expect(404);
      await http
        .get('/openapi.json')
        .set('x-schoolsoft-gateway', gateway)
        .expect(404);
    } finally {
      await production.close();
    }
  });

  it('verifies accounts, provisions an owner, scopes tenant reads, and protects notifications', async () => {
    const http = request(app.getHttpServer());
    const ownerIp = '192.0.2.10';
    const memberIp = '192.0.2.11';
    const owner = await verifyAndSignIn(ownerEmail, ownerIp);
    const member = await verifyAndSignIn(memberEmail, memberIp);
    const northOrg = await headers(
      http.post('/v1/organizations'),
      ownerIp,
      owner,
    )
      .send({ name: 'North school', slug: north })
      .expect(201);
    await headers(http.post('/v1/organizations'), ownerIp, owner)
      .send({ name: 'Duplicate', slug: north })
      .expect(409);
    await headers(http.post('/v1/organizations'), ownerIp, owner)
      .send({ name: 'Invalid', slug: 'Invalid Slug' })
      .expect(400);
    await headers(http.post('/v1/organizations'), ownerIp, owner)
      .send({ name: 'South school', slug: south })
      .expect(201);

    const school = await db.school.findUniqueOrThrow({
      where: { subdomain: north },
    });
    expect(school.id).toBe(northOrg.body.id);
    await http.get(`/v1/schools/${north}`).expect(401);
    await headers(http.get(`/v1/schools/${north}`), ownerIp).expect(200, {
      name: 'North school',
      subdomain: north,
    });
    await headers(http.get('/v1/schools/unregistered-school'), ownerIp).expect(
      404,
    );
    await headers(http.get(`/v1/schools/${north}/overview`), ownerIp).expect(
      401,
    );
    const schoolOverview = await headers(
      http.get(`/v1/schools/${north}/overview`),
      ownerIp,
      owner,
    ).expect(200);
    expect(schoolOverview.body).toMatchObject({
      viewer: { id: expect.any(String) },
      organization: { id: school.id },
      role: 'owner',
    });
    await headers(
      http.get(`/v1/schools/${south}/overview`),
      memberIp,
      member,
    ).expect(404);
    await headers(
      http.post(`/v1/schools/${south}/notifications/test`),
      memberIp,
      member,
    ).expect(404);

    await headers(
      http.get(`/v1/organizations/${north}/overview`),
      memberIp,
      member,
    ).expect(404);
    const user = await db.user.findUniqueOrThrow({
      where: { email: memberEmail },
    });
    await db.member.create({
      data: {
        id: randomUUID(),
        organizationId: northOrg.body.id,
        createdAt: new Date(),
        userId: user.id,
        role: 'member',
      },
    });
    await headers(
      http.post(`/v1/schools/${north}/notifications/test`),
      memberIp,
      member,
    ).expect(403);

    const memberOverview = await headers(
      http.get(`/v1/organizations/${north}/overview`),
      memberIp,
      member,
    ).expect(200);
    expect(memberOverview.body).toMatchObject({
      role: 'member',
      memberCount: 2,
      canSendNotification: false,
    });
    const ownerOverview = await headers(
      http.get(`/v1/organizations/${north}/overview`),
      ownerIp,
      owner,
    ).expect(200);
    expect(ownerOverview.body).toMatchObject({
      role: 'owner',
      memberCount: 2,
      canSendNotification: true,
    });

    const workspace = await headers(
      http.get('/v1/workspace'),
      memberIp,
      member,
    ).expect(200);
    expect(
      workspace.body.organizations.map(({ slug }: { slug: string }) => slug),
    ).toEqual([north]);
    await headers(
      http.get(`/v1/organizations/${south}/overview`),
      memberIp,
      member,
    ).expect(404);
    await headers(
      http.post(`/v1/organizations/${south}/notifications/test`),
      memberIp,
      member,
    ).expect(404);
    await headers(
      http.post(`/v1/organizations/${north}/notifications/test`),
      memberIp,
      member,
    ).expect(403);

    const attempts = await Promise.all([
      headers(
        http.post(`/v1/organizations/${north}/notifications/test`),
        ownerIp,
        owner,
      ),
      headers(
        http.post(`/v1/organizations/${south}/notifications/test`),
        ownerIp,
        owner,
      ),
    ]);
    expect(attempts.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      200, 429,
    ]);
    expect(
      sent.filter((email) => email.subject === 'SchoolSoft test notification'),
    ).toEqual([expect.objectContaining({ to: ownerEmail })]);

    await headers(http.post('/api/auth/sign-out'), ownerIp, owner).expect(200);
    await headers(
      http.get(`/v1/organizations/${north}/overview`),
      ownerIp,
      owner,
    ).expect(401);
  });
});
