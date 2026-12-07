import { readConfig } from '../config.js';
import type { RedisService } from '../infrastructure/redis.service.js';
import { NotificationsService } from './notifications.service.js';

const user = { id: 'user', email: 'owner@example.com', emailVerified: true };
const tenant = {
  canSendNotification: true,
  organization: { name: 'Example School' },
};
const config = readConfig({
  DATABASE_URL: 'postgresql://localhost/schoolsoft',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'unit-test-only-password-with-32-characters',
  RESEND_API_KEY: 'unused',
  EMAIL_MODE: 'resend',
  EMAIL_FROM: 'notifications@example.com',
});

describe('test notifications', () => {
  const send = vi.fn();
  const reserve = vi.fn();
  const service = new NotificationsService(
    config,
    { reserveNotification: reserve } as unknown as RedisService,
    { send },
  );

  beforeEach(() => {
    send.mockReset();
    reserve.mockReset();
    reserve.mockResolvedValue(true);
  });

  it('sends only to the authenticated recipient', async () => {
    send.mockResolvedValue('sent');
    await expect(service.sendTest(user, tenant)).resolves.toEqual({
      delivery: 'sent',
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: user.email }),
    );
  });

  it('checks role and address verification before reserving delivery', async () => {
    await expect(
      service.sendTest(user, { ...tenant, canSendNotification: false }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.sendTest({ ...user, emailVerified: false }, tenant),
    ).rejects.toMatchObject({ status: 403 });
    expect(reserve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('honors a reserved cooldown and does not call the provider', async () => {
    reserve.mockResolvedValue(false);
    await expect(service.sendTest(user, tenant)).rejects.toMatchObject({
      status: 429,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('returns a public error when the provider fails', async () => {
    send.mockRejectedValue(new Error('provider response'));
    await expect(service.sendTest(user, tenant)).rejects.toMatchObject({
      status: 502,
      message: 'Email delivery is temporarily unavailable',
    });
  });
});
