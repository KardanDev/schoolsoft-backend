import { canSendNotification } from './permissions.js';

describe('tenant notification permission', () => {
  it.each(['owner', 'admin', 'member,admin'])('allows %s', (role) => {
    expect(canSendNotification(role)).toBe(true);
  });

  it.each(['member', 'superadmin', ''])('denies %s', (role) => {
    expect(canSendNotification(role)).toBe(false);
  });
});
