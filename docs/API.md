# API documentation

With `APP_ENV=development`, open `/docs` for Scalar and `/openapi.json` for the generated specification. Production keeps both routes disabled. The Scalar page is read-only. Hosted application routes still require the gateway key and the session required by the handler.

When adding or changing a Nest route, update its `@ApiOperation` summary, authentication, input and response schemas, and relevant status codes. Derive input schemas from the validation schema when available. Keep the existing `/v1` contract compatible across releases.

Better Auth runs as middleware. Keep the four endpoints used by the web proxy in [`auth-paths.ts`](../src/openapi/auth-paths.ts) aligned with the configured auth flow and API end-to-end tests. Never put tokens, gateway credentials or real user data into the specification or examples.

`pnpm check` runs the route contract test. `pnpm test:e2e` checks reference availability, production routing and application gateway enforcement.

## School registration and Principal activation

Verified Backoffice operators can list and register schools at `/v1/backoffice/schools`. Registration reserves the school code and canonical school link in one transaction. Repeating the same normalized profile returns the existing school. The school, operator, action, result and time are retained in the append-only application audit log.

The Backoffice directory uses `GET /v1/backoffice/schools/directory`. It searches name, code and subdomain case-insensitively, filters on Principal status, and returns 20 schools per page. Pages beyond the total resolve to the final page. `GET /v1/backoffice/schools/:schoolId` looks up a profile directly, and `GET /v1/backoffice/schools/overview` returns registry totals and the next eight expiring Principal invitations. The original list route remains available during the frontend rollout.

An operator issues, resends or revokes the first Principal invitation under `/v1/backoffice/schools/{schoolId}/principal`. Invitations expire after 48 hours. Resending rotates the link. Hosted dev and production send Principal invitations through Resend. Local preview returns an activation link only to the requesting operator and sends no email. For invitations that were previously previewed in hosted dev, choose **Resend invitation** to send a fresh link.

`POST /v1/activation/principal` consumes the link and creates the recipient's read-only school membership and credential in one transaction. The token digest is stored without the raw token. The frontend collects the name and new password, and then directs the recipient to the school sign-in. An invitation can create a new account. Existing-account acceptance and staff delegation require their own authorized flows.
