# API releases and recovery

The API runs as `schoolsoft-api` in `schoolsoft-517011` and `southamerica-east1`. The production web app uses Cloud Run through its server-side gateway. [API health](https://schoolsoft-api-708130761915.southamerica-east1.run.app/health/ready) · [SchoolSoft web](https://schoolsoft-three.vercel.app)

## Preview in dev

Merge the task branch into `dev` and push that branch. The workflow runs the same required checks, applies migrations to `schoolsoft_dev`, verifies the dev candidate and publishes the serving Cloud Run revision in its summary. Dev Redis is a sidecar and clears when the instance is replaced. Use synthetic accounts and email preview. [Dev infrastructure](../infra/dev/README.md)

## Release a change

The owner merges the release branch into `main`, which runs `verify` and `infrastructure` before production deployment. The production job uses GitHub OIDC to authenticate to Google Cloud and runs only when `ENABLE_PRODUCTION_DEPLOY=true`. [API workflow](../.github/workflows/ci-cd.yml)

The script builds the API and migration images with the commit and run identifiers in their tags. It runs `schoolsoft-migrate` under its own identity and waits for success. Cloud Run starts the tagged candidate at zero default traffic. The pipeline checks its readiness and verifies that a request without a gateway key gets HTTP 401. It then assigns production traffic to that revision and repeats the checks. The run summary records the candidate revision and earlier traffic allocation. [Deployment script](../scripts/deploy-cloud-run.sh)

After a release affecting auth, tenant access or notifications, use an authorized test account at the canonical web URL. Sign in, switch organizations, check the permissions relevant to the change and verify email delivery if it changed. Record the deployment run and the outcome in the Linear issue.

## Database and infrastructure changes

- Schema changes must work with the serving API during migration and while an earlier API revision is eligible for rollback. Add the new shape first, deploy compatible code, backfill where needed, and remove old fields in a later change. Review generated SQL for locking and data rewrites.
- Treat applied migrations as history. If a migration job fails, inspect the execution and the migration state before retrying. Prepare a forward fix for an applied change. Use Prisma recovery commands only after determining which SQL ran and recording the recovery in the issue.
- Terraform is planned and applied separately from application CI using the protected Google Cloud Storage state bucket. Keep provider lock changes with the Terraform change. Inspect the plan for replacements, deletion or IAM changes before applying. [Infrastructure setup](../infra/README.md)

The school identity migration assigns each existing organization a school with the same ID and an initial subdomain copied from its slug. Membership and role data stay in the existing tables. The transaction installs an insert trigger so an older API revision can keep creating organizations during rollout or traffic rollback. The canonical school subdomain stays stable if the legacy slug is edited.

Existing slugs must be lowercase DNS labels of 1–63 characters. A nonconforming slug aborts the migration and leaves legacy records intact. Check the affected slug before retrying. After a successful migration, traffic can return to the previous API revision with the additive schema in place.

## Diagnose or roll back

1. Open the failing Actions step. If migrations failed, open the corresponding `schoolsoft-migrate` execution logs. For serving errors, inspect the API revision and Cloud Run logs. Compare the deploy SHA, candidate revision and traffic in the Actions summary. [Cloud Run service](https://console.cloud.google.com/run/detail/southamerica-east1/schoolsoft-api?project=schoolsoft-517011)
2. If the candidate fails before promotion, the previous production revision keeps its traffic. Inspect the candidate logs. Retry from current `main` after the cause is fixed.
3. If the new revision is serving and you need to restore the service, confirm that the prior revision works with the current schema. Restore the previous traffic allocation recorded in the release summary. For a previous revision that served all traffic:

~~~sh
gcloud run services update-traffic schoolsoft-api --project schoolsoft-517011 --region southamerica-east1 --to-revisions PREVIOUS_REVISION=100
curl --fail https://schoolsoft-api-708130761915.southamerica-east1.run.app/health/ready
~~~

A traffic rollback leaves PostgreSQL at its current schema and data. For a database incident, coordinate Cloud SQL backup or point-in-time recovery separately. Verify the public web sign-in and the affected flow after recovery, then record the timestamps and revision in Linear. [Cloud Run traffic rollback](https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration)

## Operate and observe

- Cloud Run logs identify the revision and startup or request failures. Check PostgreSQL connections and Redis errors when readiness fails. Check Resend for a provider message status when notification delivery is involved.
- Sentry uses the API project DSN from the `schoolsoft-sentry-dsn` Secret Manager version when the repository variable `USE_SENTRY` is enabled. Use the production environment filter and correlate with the deployment run. Use synthetic data when sharing reproduction details.
- Secret Manager holds runtime and migration credentials. Coordinate gateway or session secret rotation with the web deploy, and keep tracked examples limited to placeholders. [Infrastructure secrets](../infra/README.md#populate-secret-manager-and-deploy)
