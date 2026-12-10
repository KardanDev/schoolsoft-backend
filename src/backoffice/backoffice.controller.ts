import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { DatabaseService } from '../infrastructure/database.service.js';
import { OPERATOR_AUTH, type OperatorAuth } from './operator-auth.js';

@Controller('v1/backoffice')
@ApiTags('Backoffice')
export class BackofficeController {
  constructor(
    @Inject(OPERATOR_AUTH) private readonly auth: OperatorAuth,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  @Get('session')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Get the current Backoffice operator' })
  @ApiSecurity({ gatewayKey: [], operatorSession: [] })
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
  @ApiUnauthorizedResponse({
    description: 'A verified System Administrator session is required',
  })
  async session(@Req() request: Request) {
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
        twoFactor: { verified: true },
      },
      select: { id: true, name: true, email: true },
    });
    if (!operator) throw new UnauthorizedException();
    return operator;
  }
}
