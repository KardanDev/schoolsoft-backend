import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { PrincipalInvitationsService } from './principal-invitations.service.js';

@Controller('v1/activation')
@ApiTags('Activation')
export class PrincipalActivationController {
  constructor(
    @Inject(PrincipalInvitationsService)
    private readonly invitations: PrincipalInvitationsService,
  ) {}

  @AllowAnonymous()
  @Post('principal')
  @HttpCode(200)
  @ApiOperation({ summary: 'Activate an invited school principal account' })
  @ApiSecurity({ gatewayKey: [] })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['token', 'name', 'password'],
      properties: {
        token: { type: 'string', minLength: 43, maxLength: 43 },
        name: { type: 'string', minLength: 2, maxLength: 100 },
        password: {
          type: 'string',
          format: 'password',
          minLength: 12,
          maxLength: 128,
        },
      },
    },
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['schoolUrl'],
      properties: { schoolUrl: { type: 'string', format: 'uri' } },
    },
  })
  @ApiBadRequestResponse({
    description: 'The submission or client address is invalid',
  })
  @ApiUnauthorizedResponse({
    description: 'Gateway authorization is missing or invalid',
  })
  @ApiNotFoundResponse({ description: 'The activation link is unavailable' })
  @ApiConflictResponse({ description: 'The activation could not be completed' })
  @ApiTooManyRequestsResponse({
    description: 'The activation attempt limit is active',
  })
  @ApiServiceUnavailableResponse({
    description: 'Activation is temporarily unavailable',
  })
  async activate(@Req() request: Request, @Body() body: unknown) {
    await this.invitations.checkActivationRate(
      request.get('x-schoolsoft-client-ip'),
      request.socket.remoteAddress,
    );
    return this.invitations.activate(body);
  }
}
