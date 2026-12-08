# Dev API infrastructure

The `dev` branch serves `schoolsoft-api-dev`. It uses its own PostgreSQL database and restricted users on the existing Cloud SQL instance, its own Cloud Run identities and secrets, and a Redis sidecar. Redis and dev sessions can reset when Cloud Run replaces or scales down the instance. Dev runs at zero minimum instances and uses preview email and synthetic accounts.

## Provision once

1. Initialize this Terraform directory with the existing private state bucket and a separate `dev` prefix. Apply the reviewed plan using the same Google Cloud project, region, and GitHub owner and repository IDs as the production setup.
2. Use Cloud SQL Auth Proxy and an authorized PostgreSQL administrator to create login roles named `schoolsoft_dev_migrator` and `schoolsoft_dev_app` with generated passwords and no administrative attributes. Set `schoolsoft_dev` ownership to the migrator, deny public access and grant the application role connection, schema usage and default table and sequence access. Verify neither role has access to production tables.
3. Add the two separate Cloud SQL socket URLs to `schoolsoft-dev-database-url` and `schoolsoft-dev-migration-database-url`. Generate separate `schoolsoft-dev-auth-secret` and `schoolsoft-dev-gateway-key` values. Configure the latter as sensitive `API_GATEWAY_KEY` in the dev Vercel project.
4. Bootstrap `schoolsoft-api-dev` and `schoolsoft-migrate-dev` from a current `dev` checkout with an authorized operator. Use `scripts/deploy-dev.sh --bootstrap` with the GitHub run metadata and output variables. Grant `schoolsoft-dev-deploy` the Cloud Run Developer role on the two dev resources. The dedicated dev identity pool accepts only the backend repository on `dev` in the GitHub `dev` environment.
5. Configure the dev GitHub environment variables from `terraform output -json github_dev_variables`, set `DEV_WEB_ORIGIN` to the dev website and enable dev deployment after bootstrap. Configure the dev Vercel `API_ORIGIN` from the API service URL.

Production Terraform state remains at `foundation`. Apply dev infrastructure from this directory with its own state. The owner merges release work into `main` to start production deployment.
