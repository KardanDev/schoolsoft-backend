export function canSendNotification(role: string): boolean {
  return role
    .split(',')
    .some((entry) => entry.trim() === 'owner' || entry.trim() === 'admin');
}
