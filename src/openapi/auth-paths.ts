import type { OpenAPIObject, SchemaObject } from '@nestjs/swagger';

const credentials: Record<string, SchemaObject> = {
  email: { type: 'string', format: 'email' },
  password: { type: 'string', format: 'password', writeOnly: true },
  callbackURL: {
    type: 'string',
    description: 'Redirect on the trusted web origin',
  },
  rememberMe: { type: 'boolean' },
};

const user: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string', format: 'email' },
    emailVerified: { type: 'boolean' },
    image: { type: 'string', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'name', 'email', 'emailVerified', 'createdAt', 'updatedAt'],
};

const tag = ['Authentication'];
const gateway = [{ gatewayKey: [] }];
const deniedGateway = {
  description: 'Gateway authorization is missing or invalid',
};
const invalidCredentials = { description: 'Email or password is invalid' };
const throttled = { description: 'Authentication rate limit exceeded' };

// Better Auth uses Express middleware, so Nest cannot discover these routes.
export const authPaths: OpenAPIObject['paths'] = {
  '/api/auth/sign-up/email': {
    post: {
      tags: tag,
      summary: 'Create an account when sign-up is enabled',
      description:
        'A verification email is sent when email delivery is enabled.',
      security: gateway,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                ...credentials,
                name: { type: 'string' },
                image: { type: 'string' },
              },
              required: ['name', 'email', 'password'],
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Account details and a token if a session was created',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { token: { type: 'string', nullable: true }, user },
                required: ['token', 'user'],
              },
            },
          },
        },
        400: { description: 'Sign-up is disabled or the input is invalid' },
        401: deniedGateway,
        422: { description: 'The account could not be created' },
        429: throttled,
      },
    },
  },
  '/api/auth/sign-in/email': {
    post: {
      tags: tag,
      summary: 'Sign in with email and password',
      security: gateway,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: credentials,
              required: ['email', 'password'],
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Session established and an HttpOnly cookie set',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  redirect: { type: 'boolean' },
                  token: { type: 'string' },
                  url: { type: 'string' },
                  user,
                },
                required: ['redirect', 'token', 'user'],
              },
            },
          },
        },
        400: { description: 'Sign-in input is invalid' },
        401: {
          description: `${invalidCredentials.description}, or gateway authorization failed`,
        },
        403: {
          description:
            'Email verification or a trusted request origin is required',
        },
        429: throttled,
      },
    },
  },
  '/api/auth/verify-email': {
    get: {
      tags: tag,
      summary: 'Verify an email address using a verification link',
      security: gateway,
      parameters: [
        {
          name: 'token',
          in: 'query',
          required: true,
          schema: { type: 'string' },
        },
        { name: 'callbackURL', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        200: {
          description: 'Verification completed without a callback redirect',
        },
        302: { description: 'Redirect to the trusted callback URL' },
        400: { description: 'Verification token is missing or malformed' },
        401: {
          description: 'Verification token or gateway authorization is invalid',
        },
        429: throttled,
      },
    },
  },
  '/api/auth/sign-out': {
    post: {
      tags: tag,
      summary: 'End the current session',
      description:
        'Clears the session cookie. A request without a session also succeeds.',
      security: gateway,
      responses: {
        200: {
          description: 'Signed out',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { success: { type: 'boolean' } },
                required: ['success'],
              },
            },
          },
        },
        401: deniedGateway,
        429: throttled,
      },
    },
  },
};
