---
name: schoolsoft-api-lifecycle
description: Use when developing, testing, committing, reviewing, releasing, or recovering changes in the SchoolSoft NestJS API repository, especially Prisma migrations or changes consumed by the SchoolSoft web app.
---

# SchoolSoft API lifecycle

- Use the active issue and [contribution guide](../../../CONTRIBUTING.md) to choose the branch, scope tests, and prepare commits and the PR. Confirm the current Git state before staging files.
- Run `pnpm run check` for ordinary changes. Run API E2E with local PostgreSQL and Redis for changes to auth, tenant access, notifications, or route behavior. For schema changes, use `pnpm db:check` after applying migrations to a disposable database.
- Keep tenant queries scoped by organization and authenticated membership. Include a denied case when changing access. When a contract changes, link the web work and test both commits against each other before adopting the new contract.
- Use the [PR template](../../../.github/pull_request_template.md). Include evidence and any data migration, compatibility or rollout impact. Open or update external PRs within the user’s authorized scope.
- For deployment or recovery, read the [release runbook](../../../docs/RELEASES.md). Check migration completion, candidate health and gateway behavior, and the actual revision receiving traffic. Confirm any database recovery separately from the traffic change.
