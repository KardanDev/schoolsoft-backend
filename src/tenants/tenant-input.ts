import { z } from 'zod';

export const reservedSchoolLabels = new Set([
  'admin',
  'api',
  'backoffice',
  'www',
]);

export const tenantSlug = z
  .string()
  .min(3)
  .max(50)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const schoolSubdomain = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
export const createTenantInput = z.object({
  name: z.string().trim().min(2).max(80),
  slug: tenantSlug,
});
