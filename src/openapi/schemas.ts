import type { SchemaObject } from '@nestjs/swagger';

export const healthSchema: SchemaObject = {
  type: 'object',
  properties: { status: { type: 'string', enum: ['ok'] } },
  required: ['status'],
};

export const organizationSchema: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    slug: { type: 'string' },
  },
  required: ['id', 'name', 'slug'],
};

export const organizationsSchema: SchemaObject = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      ...organizationSchema.properties,
      role: { type: 'string' },
      schoolSubdomain: { type: 'string' },
    },
    required: ['id', 'name', 'slug', 'role'],
  },
};

export const overviewSchema: SchemaObject = {
  type: 'object',
  properties: {
    organization: organizationSchema,
    role: { type: 'string' },
    memberCount: { type: 'integer', minimum: 0 },
    canSendNotification: { type: 'boolean' },
  },
  required: ['organization', 'role', 'memberCount', 'canSendNotification'],
};

export const schoolSummarySchema: SchemaObject = {
  type: 'object',
  properties: { name: { type: 'string' }, subdomain: { type: 'string' } },
  required: ['name', 'subdomain'],
};

export const principalInvitationSchema: SchemaObject = {
  type: 'object',
  properties: {
    email: { type: 'string', format: 'email' },
    status: { type: 'string', enum: ['pending', 'accepted', 'revoked'] },
    delivery: {
      type: 'string',
      enum: ['pending', 'sent', 'preview', 'failed'],
    },
    expiresAt: { type: 'string', format: 'date-time' },
  },
  required: ['email', 'status', 'delivery', 'expiresAt'],
};

export const principalInvitationResultSchema: SchemaObject = {
  type: 'object',
  properties: {
    invitation: principalInvitationSchema,
    previewUrl: { type: 'string', format: 'uri' },
  },
  required: ['invitation'],
};

export const schoolProfileSchema: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    subdomain: { type: 'string' },
    code: { type: 'string', nullable: true },
    schoolUrl: { type: 'string', format: 'uri' },
    principal: { ...principalInvitationSchema, nullable: true },
    curricula: {
      type: 'array',
      items: { type: 'string', enum: ['south-african', 'cambridge'] },
    },
  },
  required: [
    'id',
    'name',
    'subdomain',
    'code',
    'schoolUrl',
    'curricula',
    'principal',
  ],
};

export const schoolCountsSchema: SchemaObject = {
  type: 'object',
  required: ['schools', 'pendingInvitations', 'activatedPrincipals'],
  properties: {
    schools: { type: 'integer', minimum: 0 },
    pendingInvitations: { type: 'integer', minimum: 0 },
    activatedPrincipals: { type: 'integer', minimum: 0 },
  },
};

export const schoolDirectorySchema: SchemaObject = {
  type: 'object',
  required: ['schools', 'total', 'page', 'pageSize'],
  properties: {
    schools: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'name', 'subdomain', 'code', 'principalStatus'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          subdomain: { type: 'string' },
          code: { type: 'string', nullable: true },
          principalStatus: {
            type: 'string',
            nullable: true,
            enum: ['pending', 'expired', 'accepted', 'revoked', null],
          },
        },
      },
    },
    total: { type: 'integer', minimum: 0 },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1 },
  },
};

export const platformSchoolOverviewSchema: SchemaObject = {
  type: 'object',
  required: ['counts', 'invitations'],
  properties: {
    counts: schoolCountsSchema,
    invitations: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'name', 'email', 'expiresAt'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
};

export const schoolOverviewSchema: SchemaObject = {
  ...overviewSchema,
  properties: {
    ...overviewSchema.properties,
    viewer: {
      type: 'object',
      properties: { id: { type: 'string' }, name: { type: 'string' } },
      required: ['id', 'name'],
    },
  },
  required: [...(overviewSchema.required ?? []), 'viewer'],
};

export const notificationDeliverySchema: SchemaObject = {
  type: 'object',
  properties: { delivery: { type: 'string', enum: ['sent', 'preview'] } },
  required: ['delivery'],
};

export const workspaceSchema: SchemaObject = {
  oneOf: [
    {
      type: 'object',
      properties: {
        viewer: { type: 'object', nullable: true, enum: [null] },
        allowSignup: { type: 'boolean' },
        requireVerification: { type: 'boolean' },
      },
      required: ['viewer', 'allowSignup', 'requireVerification'],
    },
    {
      type: 'object',
      properties: {
        viewer: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string', format: 'email' },
          },
          required: ['id', 'name', 'email'],
        },
        organizations: organizationsSchema,
      },
      required: ['viewer', 'organizations'],
    },
  ],
};
