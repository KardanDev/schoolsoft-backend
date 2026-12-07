import { readConfig } from '../config.js';
import type { DatabaseService } from '../infrastructure/database.service.js';
import { TenantsService } from './tenants.service.js';

const config = readConfig({
  DATABASE_URL: 'postgresql://localhost/schoolsoft',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'unit-test-only-password-with-32-characters',
});

const user = { id: 'user-id', emailVerified: true };
const slug = 'example-school';

describe('organization service', () => {
  const create = vi.fn();
  const findFirst = vi.fn();
  const findMany = vi.fn();
  const db = {
    organization: { create },
    member: { findFirst, findMany },
  } as unknown as DatabaseService;
  const service = new TenantsService(db, config);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('creates ownership and organization in the same write and ignores client-supplied ownership', async () => {
    create.mockResolvedValue({ id: 'org-id', name: 'Example School', slug });
    await service.create(user, {
      name: ' Example School ',
      slug,
      owner: 'different-user',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Example School',
          slug,
          members: {
            create: expect.objectContaining({ userId: user.id, role: 'owner' }),
          },
        }),
      }),
    );
  });

  it('validates the slug and refuses to read an organization without a membership', async () => {
    await expect(
      service.create(user, { slug: '..', name: 'Example School' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
    findFirst.mockResolvedValue(null);
    await expect(service.overview(user.id, slug)).rejects.toMatchObject({
      status: 404,
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, organization: { slug } },
      }),
    );
  });

  it('only queries memberships belonging to the current user', async () => {
    findMany.mockResolvedValue([
      {
        role: 'admin',
        organization: { id: 'org-id', slug, name: 'Example School' },
      },
    ]);
    await expect(service.list(user.id)).resolves.toEqual([
      { id: 'org-id', slug, name: 'Example School', role: 'admin' },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: user.id } }),
    );
  });
});
