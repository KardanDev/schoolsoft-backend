#!/usr/bin/env bash
set -euo pipefail

: "${GCP_PROJECT:?}" "${GCP_REGION:?}" "${GCP_RUNTIME_SERVICE_ACCOUNT:?}"
: "${GCP_MIGRATION_SERVICE_ACCOUNT:?}" "${CLOUD_SQL_CONNECTION:?}"
: "${CLOUD_RUN_NETWORK:?}" "${CLOUD_RUN_SUBNET:?}" "${WEB_ORIGIN:?}" "${EMAIL_FROM:?}"

registry="$GCP_REGION-docker.pkg.dev"
repository="$registry/$GCP_PROJECT/schoolsoft"
revision="$GITHUB_SHA-$GITHUB_RUN_ATTEMPT"
runtime="$repository/api:$revision"
migrations="$repository/migrations:$revision"

gcloud auth configure-docker "$registry" --quiet
docker build --target runtime --tag "$runtime" .
docker build --target migrations --tag "$migrations" .
docker push "$runtime"
docker push "$migrations"

gcloud run jobs deploy schoolsoft-migrate --quiet \
  --project "$GCP_PROJECT" --region "$GCP_REGION" --image "$migrations" \
  --service-account "$GCP_MIGRATION_SERVICE_ACCOUNT" \
  --set-cloudsql-instances "$CLOUD_SQL_CONNECTION" \
  --set-secrets 'MIGRATION_DATABASE_URL=schoolsoft-migration-database-url:latest' \
  --tasks 1 --parallelism 1 --max-retries 0 --task-timeout 600s --execute-now --wait

runtime_secrets='DATABASE_URL=schoolsoft-database-url:latest,REDIS_URL=schoolsoft-redis-url:latest,BETTER_AUTH_SECRET=schoolsoft-auth-secret:latest,API_GATEWAY_KEY=schoolsoft-gateway-key:latest,RESEND_API_KEY=schoolsoft-resend-key:latest'
if [[ "${USE_SENTRY:-false}" == "true" ]]; then
  runtime_secrets="$runtime_secrets,SENTRY_DSN=schoolsoft-sentry-dsn:latest"
fi

gcloud run deploy schoolsoft-api --quiet \
  --project "$GCP_PROJECT" --region "$GCP_REGION" --image "$runtime" \
  --allow-unauthenticated --ingress all --port 4000 \
  --service-account "$GCP_RUNTIME_SERVICE_ACCOUNT" \
  --set-cloudsql-instances "$CLOUD_SQL_CONNECTION" \
  --network "$CLOUD_RUN_NETWORK" --subnet "$CLOUD_RUN_SUBNET" --vpc-egress private-ranges-only \
  --max-instances 5 --concurrency 40 --timeout 30s --cpu 1 --memory 512Mi \
  --startup-probe 'httpGet.path=/health/ready,httpGet.port=4000,periodSeconds=5,timeoutSeconds=3,failureThreshold=20' \
  --liveness-probe 'httpGet.path=/health/live,httpGet.port=4000,periodSeconds=10,timeoutSeconds=3,failureThreshold=3' \
  --set-env-vars "^@^APP_ENV=production@WEB_ORIGIN=$WEB_ORIGIN@EMAIL_MODE=resend@EMAIL_FROM=$EMAIL_FROM@ALLOW_SIGNUP=${ALLOW_SIGNUP:-false}" \
  --set-secrets "$runtime_secrets"

url=$(gcloud run services describe schoolsoft-api --project "$GCP_PROJECT" --region "$GCP_REGION" --format='value(status.url)')
curl --fail --silent --show-error --retry 5 --retry-delay 2 "$url/health/ready"
status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "$url/v1/workspace")
test "$status" = 401
printf 'Cloud Run API: %s\n' "$url" >> "$GITHUB_STEP_SUMMARY"
