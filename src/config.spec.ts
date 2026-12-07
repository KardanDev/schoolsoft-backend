import { readConfig } from './config.js';

const env = {
  DATABASE_URL: 'postgresql://schoolsoft:schoolsoft@localhost/schoolsoft',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'testing-only-secret-with-at-least-32-characters',
  WEB_ORIGIN: 'http://localhost:3000',
  EMAIL_MODE: 'preview',
};

describe('configuration', () => {
  it('defaults to closed signup', () => {
    expect(readConfig(env).ALLOW_SIGNUP).toBe(false);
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

  it('requires a pure web origin and the correct connection schemes', () => {
    expect(() =>
      readConfig({ ...env, WEB_ORIGIN: 'http://localhost:3000/something' }),
    ).toThrow('WEB_ORIGIN');
    expect(() =>
      readConfig({ ...env, DATABASE_URL: 'https://localhost' }),
    ).toThrow('DATABASE_URL');
  });
});
