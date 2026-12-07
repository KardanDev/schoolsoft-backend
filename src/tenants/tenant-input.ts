import { z } from 'zod';

export const tenantSlug = z
  .string()
  .min(3)
  .max(50)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const createTenantInput = z.object({
  name: z.string().trim().min(2).max(80),
  slug: tenantSlug,
});
