# SchoolSoft API

NestJS and TypeScript API for the SchoolSoft foundation. Better Auth handles credentials, verification and sessions. Its organization plugin and the API share the same PostgreSQL organization and membership records. The API creates an organization and its owner in one Prisma write. Redis stores session and rate-limit state and enforces the test email cooldown across instances.

Use the [contribution guide](CONTRIBUTING.md) for local checks, commits and pull requests. The [release runbook](docs/RELEASES.md) covers production and recovery.

## Run locally

For both apps, use `pnpm dev:workspace` from the [web checkout](https://github.com/KardanDev/schoolsoft-frontend-core). For the API on its own, use Node.js 24, pnpm 12.23.0, and Docker with Compose. From this directory:

~~~sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate:deploy
pnpm db:generate
pnpm start:dev
~~~

Create `.env.local` from [.env.example](.env.example) before running the migration. Set `BETTER_AUTH_SECRET` to at least 32 random characters. If you configure `API_GATEWAY_KEY`, use the same value in the web app. The defaults use port 4000 for the API, 54329 for PostgreSQL and 56379 for Redis.

If startup reports `Invalid configuration`, fix the listed variables in `.env.local` or in the environment that starts the API. A PostgreSQL connection needs a host or Unix socket. A Redis connection needs a host and may specify an optional database number.

Open the web app at `http://localhost:3000`. Create an account and organization, open its overview, then send a test notification. Local preview mode exercises the same permission and cooldown checks and reports the result in the dashboard. Changing `EMAIL_MODE` to `resend` with a verified sender enables verification and delivery to real addresses.

## API routes

Development serves [Scalar](http://localhost:4000/docs) and the [OpenAPI document](http://localhost:4000/openapi.json). See [API documentation maintenance](docs/API.md) when changing a route.

| Method and path | Access |
| --- | --- |
| `GET /health/live` and `GET /health/ready` | Health checks. Readiness checks PostgreSQL and Redis. |
| `/api/auth/*` | Better Auth. The web app forwards sign-in, sign-up, sign-out and verification only. |
| `GET /v1/workspace` | Sign-in configuration for guests and account details plus organization memberships for signed-in users. |
| `GET /v1/organizations` | Current account’s organization memberships. |
| `POST /v1/organizations` | Signed-in account. Live email mode requires a verified address. |
| `GET /v1/organizations/:slug/overview` | Current organization member. |
| `POST /v1/organizations/:slug/notifications/test` | Current owner or admin. At most one attempt per minute per account across organizations. |

In cloud deployments, all application routes also require the gateway key held by the Vercel server. The organization slug chooses the tenant. Every tenant request checks the logged-in user’s membership in PostgreSQL. A missing tenant and an inaccessible tenant both return 404. Future tenant tables should have a required organization ID, and their read and write queries should scope records by that ID. Use the email transport interface as the boundary for adding future notification channels.

## Verify

~~~sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
~~~

Run the API E2E suite with `DATABASE_URL` and `REDIS_URL` set in the shell to a disposable, migrated database and Redis instance. It exercises real auth, membership, role changes in the database, isolation and cooldown behavior. Email delivery is intercepted by a test transport. The web repository runs Playwright against the real API and data stores.

For API exception reporting, set `SENTRY_DSN` and run the compiled process with `pnpm start:prod`. Use the runtime environment to distinguish deployed instances. The SDK excludes request contents, cookies, headers, query parameters and database values.

## Deploy

The [Google Cloud deployment guide](infra/README.md) covers first-time setup and the [GitHub Actions workflow](.github/workflows/ci-cd.yml). CI checks pull requests. Once enabled on `main`, a release builds the API and migration images, applies migrations in a Cloud Run job, and verifies a candidate revision before moving production traffic.
