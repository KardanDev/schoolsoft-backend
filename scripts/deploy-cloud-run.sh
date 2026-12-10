#!/usr/bin/env bash
set -euo pipefail

: "${GCP_PROJECT:?}" "${GCP_REGION:?}" "${GCP_RUNTIME_SERVICE_ACCOUNT:?}"
: "${GCP_MIGRATION_SERVICE_ACCOUNT:?}" "${CLOUD_SQL_CONNECTION:?}"
: "${CLOUD_RUN_NETWORK:?}" "${CLOUD_RUN_SUBNET:?}" "${WEB_ORIGIN:?}" "${EMAIL_FROM:?}"
: "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_STEP_SUMMARY:?}"

require_current_main() {
  local main_sha
  main_sha=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
  if [[ "$main_sha" != "$GITHUB_SHA" ]]; then
    printf 'Skipping the release because main has advanced beyond %s.\n' "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
}

smoke_api() {
  local url="$1" status
  curl --fail --silent --show-error --connect-timeout 8 --max-time 20 \
    --retry 5 --retry-delay 2 "$url/health/ready"
  status=$(curl --silent --show-error --connect-timeout 8 --max-time 20 \
    --output /dev/null --write-out '%{http_code}' "$url/v1/workspace")
  if [[ "$status" != 401 ]]; then
    printf 'Expected HTTP 401 from the gateway at %s. Got %s.\n' "$url" "$status" >&2
    return 1
  fi
}

require_current_main

service='schoolsoft-api'
cloud_args=(--project "$GCP_PROJECT" --region "$GCP_REGION" --quiet)
registry="$GCP_REGION-docker.pkg.dev"
repository="$registry/$GCP_PROJECT/schoolsoft"
image_tag="$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
candidate_tag='candidate'
runtime="$repository/api:$image_tag"
migrations="$repository/migrations:$image_tag"

gcloud auth configure-docker "$registry" --quiet
docker build --target runtime --tag "$runtime" .
docker build --target migrations --tag "$migrations" .
docker push "$runtime"
docker push "$migrations"

require_current_main
gcloud run jobs deploy schoolsoft-migrate "${cloud_args[@]}" --image "$migrations" \
  --service-account "$GCP_MIGRATION_SERVICE_ACCOUNT" \
  --set-cloudsql-instances "$CLOUD_SQL_CONNECTION" \
  --set-secrets 'MIGRATION_DATABASE_URL=schoolsoft-migration-database-url:latest' \
  --tasks 1 --parallelism 1 --max-retries 0 --task-timeout 600s --execute-now --wait

runtime_secrets='DATABASE_URL=schoolsoft-database-url:latest,REDIS_URL=schoolsoft-redis-url:latest,BETTER_AUTH_SECRET=schoolsoft-auth-secret:latest,API_GATEWAY_KEY=schoolsoft-gateway-key:latest,RESEND_API_KEY=schoolsoft-resend-key:latest'
runtime_env="^|^APP_ENV=production|WEB_ORIGIN=$WEB_ORIGIN|EMAIL_MODE=resend|EMAIL_FROM=$EMAIL_FROM|SENTRY_RELEASE=$GITHUB_SHA"
if [[ -n "${BACKOFFICE_ORIGIN:-}" ]]; then
  runtime_env="$runtime_env|BACKOFFICE_ORIGIN=$BACKOFFICE_ORIGIN"
  runtime_secrets="$runtime_secrets,BACKOFFICE_AUTH_SECRET=schoolsoft-backoffice-auth-secret:latest"
fi
if [[ "${USE_SENTRY:-false}" == "true" ]]; then
  runtime_secrets="$runtime_secrets,SENTRY_DSN=schoolsoft-sentry-dsn:latest"
fi

gcloud run deploy "$service" "${cloud_args[@]}" --image "$runtime" \
  --no-traffic --tag "$candidate_tag" \
  --allow-unauthenticated --ingress all --port 4000 \
  --service-account "$GCP_RUNTIME_SERVICE_ACCOUNT" \
  --set-cloudsql-instances "$CLOUD_SQL_CONNECTION" \
  --network "$CLOUD_RUN_NETWORK" --subnet "$CLOUD_RUN_SUBNET" --vpc-egress private-ranges-only \
  --max-instances 5 --concurrency 40 --timeout 30s --cpu 1 --memory 512Mi \
  --startup-probe 'httpGet.path=/health/ready,httpGet.port=4000,periodSeconds=5,timeoutSeconds=3,failureThreshold=20' \
  --liveness-probe 'httpGet.path=/health/live,httpGet.port=4000,periodSeconds=10,timeoutSeconds=3,failureThreshold=3' \
  --set-env-vars "$runtime_env" \
  --set-secrets "$runtime_secrets"

service_status=$(gcloud run services describe "$service" "${cloud_args[@]}" --format='json(status)')
candidate=$(jq -er --arg tag "$candidate_tag" '.status.traffic[] | select(.tag == $tag)' <<< "$service_status")
candidate_url=$(jq -er '.url' <<< "$candidate")
candidate_revision=$(jq -er '.revisionName' <<< "$candidate")
url=$(jq -er '.status.url' <<< "$service_status")
previous=$(jq -r '[.status.traffic[] | select((.percent // 0) > 0) | "\(.revisionName)=\(.percent)"] | join(",")' <<< "$service_status")

printf 'Candidate revision `%s`\n\nPrevious traffic `%s`\n' \
  "$candidate_revision" "${previous:-none}" >> "$GITHUB_STEP_SUMMARY"
smoke_api "$candidate_url"
require_current_main

gcloud run services update-traffic "$service" "${cloud_args[@]}" \
  --to-revisions "$candidate_revision=100" --remove-tags "$candidate_tag"
smoke_api "$url"
printf '\n[Production API](%s) serves revision `%s`.\n' "$url" "$candidate_revision" >> "$GITHUB_STEP_SUMMARY"
