import { readConfig } from '../config.js';
import { ResendEmailTransport } from './email.service.js';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

const env = {
  DATABASE_URL: 'postgresql://localhost/schoolsoft',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'unit-test-only-password-with-32-characters',
};
const email = {
  to: 'owner@example.com',
  subject: 'test',
  text: 'test content',
  idempotencyKey: 'test/unique',
};

describe('email transport', () => {
  beforeEach(() => send.mockReset());

  it('runs in preview without sending a network request', async () => {
    const transport = new ResendEmailTransport(readConfig(env));
    await expect(transport.send(email)).resolves.toBe('preview');
    expect(send).not.toHaveBeenCalled();
  });

  it('calls Resend with the configured sender and idempotency key', async () => {
    const transport = new ResendEmailTransport(
      readConfig({
        ...env,
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 'unused',
        EMAIL_FROM: 'notifications@example.com',
      }),
    );
    send.mockResolvedValue({ data: { id: 'message-id' }, error: null });
    await expect(transport.send(email)).resolves.toBe('sent');
    expect(send).toHaveBeenCalledWith(
      {
        from: 'notifications@example.com',
        to: email.to,
        subject: email.subject,
        text: email.text,
      },
      { idempotencyKey: email.idempotencyKey },
    );

    send.mockResolvedValue({
      data: null,
      error: { message: 'provider details' },
    });
    await expect(transport.send(email)).rejects.toThrow(
      'Email provider did not accept the message',
    );
  });
});
