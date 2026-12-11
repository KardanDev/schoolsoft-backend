#!/usr/bin/env bash
set -euo pipefail

: "${DEV_GCP_PROJECT:?}" "${DEV_GCP_REGION:?}" "${DEV_CLOUD_SQL_CONNECTION:?}" "${DEV_WEB_ORIGIN:?}"
: "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_STEP_SUMMARY:?}"

traffic_flags=(--no-traffic)
if [[ $# == 1 && "$1" == --bootstrap ]]; then
  traffic_flags=(--allow-unauthenticated --ingress all)
elif [[ $# != 0 || "${GITHUB_REF:-}" != refs/heads/dev ]]; then
  printf 'Dev deployment requires the dev branch or an explicit bootstrap.\n' >&2
  exit 1
fi

project="$DEV_GCP_PROJECT"
region="$DEV_GCP_REGION"
if [[ "$DEV_WEB_ORIGIN" != https://schoolsoft-dev.vercel.app ||
      "$DEV_CLOUD_SQL_CONNECTION" != "$project:$region:schoolsoft" ]]; then
  printf 'Unexpected dev origin or Cloud SQL connection.\n' >&2
  exit 1
fi

service='schoolsoft-api-dev'
job='schoolsoft-migrate-dev'
cloud_args=(--project "$project" --region "$region" --quiet)
registry="$region-docker.pkg.dev"
repository="$registry/$project/schoolsoft-dev"
tag="$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
runtime="$repository/api:$tag"
migrations="$repository/migrations:$tag"
redis="$repository/redis:7.2-alpine"
runtime_env="^|^APP_ENV=development|WEB_ORIGIN=$DEV_WEB_ORIGIN|EMAIL_MODE=preview|REDIS_URL=redis://127.0.0.1:6379|DATABASE_POOL_SIZE=3"
runtime_secrets='DATABASE_URL=schoolsoft-dev-database-url:latest,BETTER_AUTH_SECRET=schoolsoft-dev-auth-secret:latest,API_GATEWAY_KEY=schoolsoft-dev-gateway-key:latest'
if [[ -n "${DEV_BACKOFFICE_ORIGIN:-}" ]]; then
  [[ "$DEV_BACKOFFICE_ORIGIN" == https://schoolsoft-backoffice-dev.vercel.app ]]
  : "${DEV_BACKOFFICE_EMAIL_FROM:?}"
  runtime_env="$runtime_env|BACKOFFICE_ORIGIN=$DEV_BACKOFFICE_ORIGIN|BACKOFFICE_EMAIL_FROM=$DEV_BACKOFFICE_EMAIL_FROM"
  runtime_secrets="$runtime_secrets,BACKOFFICE_AUTH_SECRET=schoolsoft-dev-backoffice-auth-secret:latest,BACKOFFICE_RESEND_API_KEY=schoolsoft-dev-backoffice-resend-key:latest"
fi

require_current_dev() {
  if [[ "$(git ls-remote --exit-code origin refs/heads/dev | cut -f1)" != "$GITHUB_SHA" ]]; then
    printf 'Dev moved beyond %s. Skipping this deployment.\n' "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
}

check_api() {
  local url=$1 status
  curl -fsS --connect-timeout 8 --max-time 25 --retry 5 --retry-delay 2 "$url/health/ready"
  status=$(curl -sS --connect-timeout 8 --max-time 20 \
    --output /dev/null --write-out '%{http_code}' "$url/v1/workspace")
  if [[ "$status" != 401 ]]; then
    printf 'Expected HTTP 401 from the dev API gateway. Got %s.\n' "$status" >&2
    exit 1
  fi
}

require_current_dev
gcloud auth configure-docker "$registry" --quiet
docker build --target runtime --tag "$runtime" .
docker build --target migrations --tag "$migrations" .
docker push "$runtime"
docker push "$migrations"
docker pull --platform linux/amd64 redis:7.2-alpine
docker tag redis:7.2-alpine "$redis"
docker push "$redis"
require_current_dev

gcloud run jobs deploy "$job" "${cloud_args[@]}" --image "$migrations" \
  --service-account "schoolsoft-dev-migrate@$project.iam.gserviceaccount.com" \
  --set-cloudsql-instances "$DEV_CLOUD_SQL_CONNECTION" \
  --set-secrets MIGRATION_DATABASE_URL=schoolsoft-dev-migration-database-url:latest \
  --tasks 1 --parallelism 1 --max-retries 0 --task-timeout 600s --execute-now --wait

gcloud run deploy "$service" "${cloud_args[@]}" "${traffic_flags[@]}" \
  --tag candidate --service-account "schoolsoft-dev-runtime@$project.iam.gserviceaccount.com" \
  --set-cloudsql-instances "$DEV_CLOUD_SQL_CONNECTION" \
  --min 0 --max 1 --concurrency 20 --timeout 30s \
  --container api --image "$runtime" --port 4000 --cpu 1 --memory 512Mi --depends-on redis \
  --startup-probe 'httpGet.path=/health/ready,httpGet.port=4000,periodSeconds=5,timeoutSeconds=3,failureThreshold=20' \
  --set-env-vars "$runtime_env" \
  --set-secrets "$runtime_secrets" \
  --container redis --image "$redis" --cpu 1 --memory 128Mi \
  --startup-probe tcpSocket.port=6379,periodSeconds=2,timeoutSeconds=1,failureThreshold=15

candidate=$(gcloud run services describe "$service" "${cloud_args[@]}" --format=json)
candidate_url=$(jq -er '.status.traffic[] | select(.tag == "candidate") | .url' <<< "$candidate")
revision=$(jq -er '.status.traffic[] | select(.tag == "candidate") | .revisionName' <<< "$candidate")
url=$(jq -er '.status.url' <<< "$candidate")
check_api "$candidate_url"
require_current_dev
gcloud run services update-traffic "$service" "${cloud_args[@]}" \
  --to-revisions "$revision=100" --remove-tags candidate
check_api "$url"
printf '\n[Dev API](%s) serves revision %s.\n' "$url" "$revision" >> "$GITHUB_STEP_SUMMARY"
