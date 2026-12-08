# Deploy SchoolSoft to Google Cloud

Terraform manages the persistent infrastructure in a billing-enabled Google Cloud project. GitHub Actions deploys the API service and executes the migration job. Production and dev have separate deployments and credentials. Use [the dev runbook](dev/README.md) for preview infrastructure.

## Provision the infrastructure

1. Create or select the project and authenticate Terraform with Google Application Default Credentials. Provide `project_id`, `region`, and the numeric owner and backend repository IDs from GitHub in a local `.tfvars` file. [Example variables](example.tfvars.example)
2. Create a private, versioned Google Cloud Storage bucket for state. Run `terraform init -backend-config=bucket=YOUR_BUCKET -backend-config=prefix=foundation`, followed by `terraform plan` and `terraform apply` from this directory. The infrastructure provisions a VPC and subnet, Cloud SQL PostgreSQL, Memorystore Redis, Artifact Registry, Secret Manager entries, and GitHub OIDC identities.
3. Use `terraform output -json github_backend_variables` to set the matching variables in the backend repository. Create a GitHub deployment environment named `production` and limit deployments to `main`. The identity provider matches the numeric repository and owner IDs, the branch, and this environment.

The defaults size PostgreSQL and Redis for an initial development server. The variables allow independently increasing capacity and switching either service to a highly available tier.

## Set up PostgreSQL access

Connect to the `schoolsoft` database as the Cloud SQL administrator through the Cloud SQL Auth Proxy. Create separate login roles for the migration job and the API, and set passwords interactively with `\password` in psql.

~~~sql
CREATE ROLE schoolsoft_migrator LOGIN;
CREATE ROLE schoolsoft_app LOGIN;
ALTER SCHEMA public OWNER TO schoolsoft_migrator;
GRANT CONNECT ON DATABASE schoolsoft TO schoolsoft_migrator, schoolsoft_app;
GRANT USAGE ON SCHEMA public TO schoolsoft_app;
ALTER DEFAULT PRIVILEGES FOR ROLE schoolsoft_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO schoolsoft_app;
~~~

Use the Cloud SQL Unix socket in both PostgreSQL URLs, with each role’s own password. URL-encode the credentials and socket path. For example:

~~~text
postgresql://schoolsoft_app:<encoded-password>@localhost:5432/schoolsoft?host=%2Fcloudsql%2FPROJECT%3AREGION%3AINSTANCE
~~~

The Cloud Run service and job receive the Cloud SQL attachment. The API connects to Redis through Direct VPC egress. Use the instance’s private host, port and AUTH string with `redis://:<encoded-auth>@HOST:PORT`. [Cloud Run networking](https://docs.cloud.google.com/run/docs/configuring/vpc-direct-vpc) · [Cloud SQL connections from Cloud Run](https://docs.cloud.google.com/sql/docs/postgres/connect-run)

## Populate Secret Manager and deploy

| Secret ID | Value |
| --- | --- |
| `schoolsoft-database-url` | Runtime PostgreSQL URL for `schoolsoft_app`. |
| `schoolsoft-migration-database-url` | Migration PostgreSQL URL for `schoolsoft_migrator`. |
| `schoolsoft-redis-url` | Private Memorystore URL including Redis AUTH. |
| `schoolsoft-auth-secret` | Random Better Auth secret, at least 32 characters. |
| `schoolsoft-gateway-key` | A separate random secret, at least 32 characters. Also set it as `API_GATEWAY_KEY` in Vercel. |
| `schoolsoft-resend-key` | API key for the verified Resend sender. |
| `schoolsoft-sentry-dsn` | Optional DSN for the API Sentry project. Set `USE_SENTRY=true` if populated. |

Set the backend GitHub variables `WEB_ORIGIN` (the canonical HTTPS URL of the Vercel app) and `EMAIL_FROM` (a verified Resend sender). Use origin values without trailing slashes. Set `ALLOW_SIGNUP=true` while onboarding authorized testers. New accounts verify their email before signing in. With signup closed, existing users can still sign in and create organizations.

Set the repository variable `ENABLE_PRODUCTION_DEPLOY=true` once these values are ready, and run the workflow on `main`. The migration job completes before a new candidate revision starts. The workflow checks readiness and gateway enforcement on the candidate before assigning production traffic. The API URL and released revision appear in the workflow summary. Configure that URL as `API_ORIGIN` in Vercel. Apply database changes that remain compatible with the preceding API revision during rollouts.

Smoke checks cover API readiness, rejection without the gateway key and, in the web workflow, the connection from Vercel to Cloud Run. A live check after setup is to sign up with an authorized mailbox, verify the address, open an organization’s overview and send a test email to the same mailbox.
