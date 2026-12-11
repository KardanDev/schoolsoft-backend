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
  '/api/operator-auth/sign-in/email': {
    post: {
      tags: ['Backoffice'],
      summary: 'Start Backoffice sign-in with an enrolled operator',
      security: gateway,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: credentials.email,
                password: credentials.password,
              },
            },
          },
        },
      },
      responses: {
        200: {
          description:
            'Email code challenge established with an HttpOnly challenge cookie',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['twoFactorRedirect', 'twoFactorMethods'],
                properties: {
                  twoFactorRedirect: { type: 'boolean', enum: [true] },
                  twoFactorMethods: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
              },
            },
          },
        },
        401: invalidCredentials,
        403: { description: 'Backoffice origin is required' },
        429: throttled,
      },
    },
  },
  '/api/operator-auth/two-factor/send-otp': {
    post: {
      tags: ['Backoffice'],
      summary: 'Send a one-time code for the current Backoffice challenge',
      security: gateway,
      responses: {
        200: {
          description: 'Email code accepted for delivery',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { status: { type: 'boolean' } },
                required: ['status'],
              },
            },
          },
        },
        401: { description: 'A valid password challenge is required' },
        429: throttled,
        503: { description: 'Email delivery unavailable' },
      },
    },
  },
  '/api/operator-auth/two-factor/verify-otp': {
    post: {
      tags: ['Backoffice'],
      summary: 'Verify the Backoffice code sent by email',
      security: gateway,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['code'],
              properties: {
                code: {
                  type: 'string',
                  pattern: '^[0-9]{6}$',
                  writeOnly: true,
                },
              },
            },
          },
        },
      },
      responses: {
        200: {
          description:
            'Backoffice session established with an HttpOnly session cookie',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token', 'user'],
                properties: { token: { type: 'string' }, user },
              },
            },
          },
        },
        401: { description: 'The code or challenge is invalid' },
        429: throttled,
      },
    },
  },
  '/api/operator-auth/sign-out': {
    post: {
      tags: ['Backoffice'],
      summary: 'End the current Backoffice session',
      security: [{ gatewayKey: [], operatorSession: [] }],
      responses: {
        200: {
          description: 'Backoffice session cookie cleared',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['success'],
                properties: { success: { type: 'boolean' } },
              },
            },
          },
        },
        401: deniedGateway,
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
