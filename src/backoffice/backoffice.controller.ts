import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
  type SchemaObject,
} from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import { DatabaseService } from '../infrastructure/database.service.js';
import { schoolProfileSchema } from '../openapi/schemas.js';
import { OPERATOR_AUTH, type OperatorAuth } from './operator-auth.js';
import {
  SchoolRegistryService,
  schoolProfileInput,
} from './school-registry.service.js';

@Controller('v1/backoffice')
@ApiTags('Backoffice')
@ApiSecurity({ gatewayKey: [], operatorSession: [] })
@ApiUnauthorizedResponse({
  description: 'A verified System Administrator session is required',
})
export class BackofficeController {
  constructor(
    @Inject(OPERATOR_AUTH) private readonly auth: OperatorAuth,
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(SchoolRegistryService)
    private readonly schools: SchoolRegistryService,
  ) {}

  @Get('session')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Get the current Backoffice operator' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['id', 'name', 'email'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        email: { type: 'string', format: 'email' },
      },
    },
  })
  session(@Req() request: Request) {
    return this.getOperator(request);
  }

  @Get('schools')
  @AllowAnonymous()
  @ApiOperation({
    summary: 'List registered schools for the platform operator',
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['schools'],
      properties: { schools: { type: 'array', items: schoolProfileSchema } },
    },
  })
  async listSchools(@Req() request: Request) {
    await this.getOperator(request);
    return this.schools.list();
  }

  @Post('schools')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Register a school and reserve its code and link' })
  @ApiBody({
    schema: z.toJSONSchema(schoolProfileInput, {
      target: 'openapi-3.0',
      io: 'input',
    }) as SchemaObject,
  })
  @ApiCreatedResponse({ schema: schoolProfileSchema })
  @ApiBadRequestResponse({ description: 'School profile is invalid' })
  @ApiConflictResponse({
    description: 'School address or code is already reserved',
  })
  async createSchool(@Req() request: Request, @Body() input: unknown) {
    const actor = await this.getOperator(request);
    return this.schools.create(actor.id, input);
  }

  private async getOperator(request: Request) {
    if (!this.auth) throw new NotFoundException();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session?.session.mfaVerified) throw new UnauthorizedException();

    const operator = await this.database.user.findFirst({
      where: {
        id: session.user.id,
        systemAdmin: true,
        emailVerified: true,
        twoFactorEnabled: true,
      },
      select: { id: true, name: true, email: true },
    });
    if (!operator) throw new UnauthorizedException();
    return operator;
  }
}
