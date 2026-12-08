# Develop the SchoolSoft API

Use Node.js 24, the pnpm version in [package.json](package.json), and Docker with Compose. Keep the repositories as sibling directories named `backend` and `web` if you want to use the default browser test configuration. [Web repository](https://github.com/KardanDev/schoolsoft-frontend-core)

## Start work

1. Open or select the Linear issue for the work and record its acceptance criteria. For changes spanning both repositories, use the same issue and link both pull requests.
2. Sync the active release branch and create an issue branch such as `sch-123/validate-organization-slugs`. Keep independent changes in independent branches.
3. Copy [.env.example](.env.example) to `.env.local` if you need a local configuration. Generate a local Better Auth secret with `node -p "require('node:crypto').randomBytes(48).toString('base64url')"`. Use the same `WEB_ORIGIN` and optional gateway key in both apps. The example uses email preview for local work.

~~~sh
git fetch origin
git switch -c sch-123/validate-organization-slugs origin/release/phase-1a
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate:deploy
pnpm db:generate
pnpm start:dev
~~~

The API runs on port 4000. Open the web app through its configured origin, usually `http://localhost:3000`. Compose keeps PostgreSQL data when stopped with `docker compose down`.

## Verify the change

| Change | Evidence to collect |
| --- | --- |
| API, service or config | Run `pnpm run check` for the build, formatting, types, lint and unit tests. |
| Authentication, tenant access or notifications | Run API E2E against local PostgreSQL and Redis. Cover the permitted caller and denied cases relevant to the change. |
| Prisma schema | Generate and review the SQL with `pnpm db:migrate:dev --name describe_change`. Commit the schema and migration together. Apply the migrations to a disposable database and run `pnpm db:check`. |
| API consumed by the web app | Run the web browser suite with this API checkout. Record both commit SHAs if the change spans repositories. |
| Terraform | Run the infrastructure checks below. Review a plan before applying any cloud changes. |

The API E2E suite uses the `DATABASE_URL` and `REDIS_URL` exported in the shell. For a local run with those values in `.env.local`, use the disposable Compose data stores and run:

~~~sh
node --env-file=.env.local node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts
~~~

Run the same infrastructure checks as GitHub from `infra/`.

~~~sh
terraform fmt -check -recursive
terraform init -backend=false -lockfile=readonly -input=false
terraform validate
~~~

Use a fresh checkout for credential-free infrastructure validation if the current `infra/` checkout is initialized against the production state bucket.

Both `main` and `release/phase-1a` require `verify` and `infrastructure` before merging API changes. Each pull request in a stack runs the same checks, including after a change to its base branch. For web changes, the protected branches require `verify` and `browser`.

## Preview a task

Merge the issue branch into `dev` locally and push the resulting integration commit. That push deploys the preview after CI. Open the review PR from the original issue branch to `release/phase-1a`. Keep independent preview work out of the release by promoting individual task PRs.

For related API changes, use a GitHub PR stack rooted in `release/phase-1a`. Base each child on the preceding issue branch and verify each ready layer on `dev` in order.

~~~sh
git fetch origin
git switch dev
git pull --ff-only origin dev
git merge --no-ff sch-123/your-task
git push origin dev
~~~

## Commit and open a pull request

- Enable the repository’s staged whitespace check once per clone with `git config core.hooksPath .githooks`.
- Review `git diff` and stage the files that belong to the change. Commit an independently understandable change with an imperative title, for example `Reject invalid SchoolSoft organization slugs`. Include the issue identifier in the branch or PR and add a commit body when the reasoning matters.
- Open the task PR against `release/phase-1a` with `Refs SCH-123` in the body. Use the [PR template](.github/pull_request_template.md) to record verification, compatibility, migration and rollout impact. Keep credentials, .env files, Terraform state and real school data out of commits and test artifacts.
- Wait for `verify` and `infrastructure` and address feedback. Leave the PR for the owner to merge. The owner promotes the release branch to `main`.
- Dependabot opens dependency update PRs for Node packages, workflows, the Docker base image and Terraform. Review the release notes and lockfile changes, then use the same checks and release flow.

For a consumer change, keep the old and new API contracts usable during rollout. Ship the compatible API first, then the web app. Remove a retired contract in a later release after clients have moved.

See the [release and incident runbook](docs/RELEASES.md) and the [SchoolSoft API lifecycle skill](.agents/skills/schoolsoft-api-lifecycle/SKILL.md).
