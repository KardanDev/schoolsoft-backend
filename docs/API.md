# API documentation

With `APP_ENV=development`, open `/docs` for Scalar and `/openapi.json` for the generated specification. Production keeps both routes disabled. The Scalar page is read-only. Hosted application routes still require the gateway key and the session required by the handler.

When adding or changing a Nest route, update its `@ApiOperation` summary, authentication, input and response schemas, and relevant status codes. Derive input schemas from the validation schema when available. Keep the existing `/v1` contract compatible across releases.

Better Auth runs as middleware. Keep the four endpoints used by the web proxy in [`auth-paths.ts`](../src/openapi/auth-paths.ts) aligned with the configured auth flow and API end-to-end tests. Never put tokens, gateway credentials or real user data into the specification or examples.

`pnpm check` runs the route contract test. `pnpm test:e2e` checks reference availability, production routing and application gateway enforcement.
