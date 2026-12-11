import { readConfig } from './config.js';

const env = {
  DATABASE_URL: 'postgresql://schoolsoft:schoolsoft@localhost/schoolsoft',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'testing-only-secret-with-at-least-32-characters',
  WEB_ORIGIN: 'http://localhost:3000',
  EMAIL_MODE: 'preview',
};

describe('configuration', () => {
  it('keeps Backoffice unconfigured by default and requires a separate origin and secret', () => {
    expect(readConfig(env).BACKOFFICE_ORIGIN).toBeUndefined();
    expect(() =>
      readConfig({ ...env, BACKOFFICE_ORIGIN: 'http://localhost:3001' }),
    ).toThrow('BACKOFFICE_ORIGIN');
    expect(() =>
      readConfig({
        ...env,
        BACKOFFICE_ORIGIN: 'http://admin.localhost:3001',
        BACKOFFICE_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      }),
    ).toThrow('BACKOFFICE_AUTH_SECRET');
  });

  it('requires HTTPS and credentials for production', () => {
    expect(() => readConfig({ ...env, APP_ENV: 'production' })).toThrow(
      'Invalid configuration',
    );
    expect(
      readConfig({
        ...env,
        APP_ENV: 'production',
        WEB_ORIGIN: 'https://school.example.com',
        API_GATEWAY_KEY: 'server-only-testing-key-at-least-32-characters',
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 're_placeholder',
        EMAIL_FROM: 'SchoolSoft <school@example.com>',
      }).APP_ENV,
    ).toBe('production');
  });

  it('requires an email sender and credential for hosted Backoffice in preview mode', () => {
    const hosted = {
      ...env,
      BACKOFFICE_ORIGIN: 'https://backoffice.example.com',
      BACKOFFICE_AUTH_SECRET: 'separate-testing-secret-at-least-32-characters',
    };
    expect(() => readConfig(hosted)).toThrow('BACKOFFICE_EMAIL_FROM');
    expect(
      readConfig({
        ...hosted,
        BACKOFFICE_EMAIL_FROM: 'backoffice@example.com',
        BACKOFFICE_RESEND_API_KEY: 'test-key',
      }).EMAIL_MODE,
    ).toBe('preview');
  });

  it('requires a pure web origin and the correct connection schemes', () => {
    expect(() =>
      readConfig({ ...env, WEB_ORIGIN: 'http://localhost:3000/something' }),
    ).toThrow('WEB_ORIGIN');
    expect(() =>
      readConfig({ ...env, DATABASE_URL: 'https://localhost' }),
    ).toThrow('DATABASE_URL');
  });

  it('reports the names of missing settings together', () => {
    expect(() => readConfig({})).toThrow(
      /Invalid configuration: .*DATABASE_URL.*REDIS_URL.*BETTER_AUTH_SECRET.*WEB_ORIGIN/,
    );
  });

  it.each(['DATABASE_URL', 'REDIS_URL', 'WEB_ORIGIN'] as const)(
    'reports malformed %s without exposing its value',
    (key) => {
      const malformedValue = 'malformed-private-config-value';
      const readBadConfig = () => readConfig({ ...env, [key]: malformedValue });
      expect(readBadConfig).toThrow(
        new RegExp(`Invalid configuration: ${key}:`),
      );
      expect(readBadConfig).not.toThrow(malformedValue);
    },
  );

  it.each([
    ['DATABASE_URL', 'postgresql:missing-host'],
    ['REDIS_URL', 'redis:missing-host'],
    ['REDIS_URL', 'rediss://localhost/not-a-database'],
    ['BETTER_AUTH_SECRET', 'replace-with-at-least-32-random-characters'],
  ])('rejects unusable %s values', (key, value) => {
    expect(() => readConfig({ ...env, [key]: value })).toThrow(key);
  });

  it('accepts a Cloud SQL Unix socket and a Redis TLS connection', () => {
    const values = {
      DATABASE_URL:
        'postgresql://schoolsoft:schoolsoft@localhost:5432/schoolsoft?host=%2Fcloudsql%2Fproject%3Aregion%3Ainstance',
      REDIS_URL: 'rediss://localhost:6379/1',
    };
    expect(readConfig({ ...env, ...values })).toMatchObject(values);
  });
});
