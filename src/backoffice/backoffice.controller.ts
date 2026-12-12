import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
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
import { PrincipalInvitationsService } from '../onboarding/principal-invitations.service.js';
import {
  platformSchoolOverviewSchema,
  principalInvitationResultSchema,
  schoolCountsSchema,
  schoolDirectorySchema,
  schoolProfileSchema,
} from '../openapi/schemas.js';
import { OPERATOR_AUTH, type OperatorAuth } from './operator-auth.js';
import {
  directorySorts,
  directoryStatuses,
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
    @Inject(PrincipalInvitationsService)
    private readonly invitations: PrincipalInvitationsService,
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
      required: ['schools', 'counts'],
      properties: {
        schools: { type: 'array', items: schoolProfileSchema },
        counts: schoolCountsSchema,
      },
    },
  })
  async listSchools(@Req() request: Request) {
    await this.getOperator(request);
    return this.schools.list();
  }

  @Get('schools/directory')
  @AllowAnonymous()
  @ApiOperation({
    summary: 'Find registered schools with filters, sorting and pagination',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    schema: { type: 'string', maxLength: 80 },
  })
  @ApiQuery({ name: 'status', required: false, enum: directoryStatuses })
  @ApiQuery({ name: 'sort', required: false, enum: directorySorts })
  @ApiQuery({
    name: 'page',
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 99999, default: 1 },
  })
  @ApiOkResponse({ schema: schoolDirectorySchema })
  @ApiBadRequestResponse({
    description: 'School directory filters are invalid',
  })
  async directory(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
  ) {
    await this.getOperator(request);
    return this.schools.directory(query);
  }

  @Get('schools/overview')
  @AllowAnonymous()
  @ApiOperation({
    summary:
      'Get registry totals and the next eight expiring Principal invitations',
  })
  @ApiOkResponse({ schema: platformSchoolOverviewSchema })
  async schoolOverview(@Req() request: Request) {
    await this.getOperator(request);
    return this.schools.overview();
  }

  @Get('schools/:schoolId')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Get one registered school by its stable ID' })
  @ApiOkResponse({ schema: schoolProfileSchema })
  @ApiNotFoundResponse({ description: 'School does not exist' })
  async schoolDetail(
    @Req() request: Request,
    @Param('schoolId') schoolId: string,
  ) {
    await this.getOperator(request);
    return this.schools.detail(schoolId);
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

  @Post('schools/:schoolId/principal/invitation')
  @AllowAnonymous()
  @HttpCode(200)
  @ApiOperation({ summary: 'Issue or resend the first Principal invitation' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        locale: { type: 'string', enum: ['en', 'pt-PT'] },
        resend: { type: 'boolean' },
      },
      required: ['email', 'locale'],
    },
  })
  @ApiOkResponse({ schema: principalInvitationResultSchema })
  @ApiBadRequestResponse({ description: 'Invitation details are invalid' })
  @ApiNotFoundResponse({ description: 'School does not exist' })
  @ApiConflictResponse({
    description: 'An existing account or invitation prevents this request',
  })
  async issuePrincipal(
    @Req() request: Request,
    @Param('schoolId') schoolId: string,
    @Body() input: unknown,
  ) {
    const actor = await this.getOperator(request);
    return this.invitations.issue(actor.id, schoolId, input);
  }

  @Post('schools/:schoolId/principal/revoke')
  @AllowAnonymous()
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke the outstanding Principal invitation' })
  @ApiOkResponse({ schema: principalInvitationResultSchema })
  @ApiNotFoundResponse({ description: 'The invitation does not exist' })
  @ApiConflictResponse({
    description: 'An accepted invitation cannot be revoked',
  })
  async revokePrincipal(
    @Req() request: Request,
    @Param('schoolId') schoolId: string,
  ) {
    const actor = await this.getOperator(request);
    return this.invitations.revoke(actor.id, schoolId);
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
