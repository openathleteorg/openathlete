import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import {
  ApiEnvSchemaType,
  CreatePersonalTokenDto,
  CreatedPersonalToken,
  McpCoachAccessDto,
  McpConnection,
  McpServerInfo,
  createPersonalTokenDtoSchema,
} from '@openathlete/shared';

import { JwtUser } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { McpAuthService } from '../auth/mcp-auth.service';
import { McpCoachAccessService } from '../auth/mcp-coach-access.service';
import { mcpUrls } from '../mcp-urls';

/** The user's AI agents: what can reach their data, and personal tokens */
@ApiTags('MCP')
@UseGuards(AuthGuard('jwt'))
@Controller('mcp')
export class McpConnectionsController {
  private readonly info: McpServerInfo;

  constructor(
    private readonly auth: McpAuthService,
    private readonly coachAccess: McpCoachAccessService,
    config: ConfigService<ApiEnvSchemaType, true>,
  ) {
    this.info = { url: mcpUrls(config).resource };
  }

  @ApiOperation({ summary: 'Address of the MCP server' })
  @Get('info')
  getInfo(): McpServerInfo {
    return this.info;
  }

  @ApiOperation({ summary: 'Agents with access to my data' })
  @Get('connections')
  list(@JwtUser() user: AuthUser): Promise<McpConnection[]> {
    return this.auth.list(user);
  }

  @ApiOperation({ summary: 'Create a personal token, shown once' })
  @ApiResponse({ status: 201 })
  @Post('tokens')
  createToken(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createPersonalTokenDtoSchema))
    body: CreatePersonalTokenDto,
  ): Promise<CreatedPersonalToken> {
    return this.auth.createPersonalToken(user, body);
  }

  @ApiOperation({ summary: 'Revoke an agent access or a personal token' })
  @Delete('connections/:mcpGrantId')
  @HttpCode(204)
  revoke(
    @JwtUser() user: AuthUser,
    @Param('mcpGrantId', ParseIntPipe) mcpGrantId: number,
  ): Promise<void> {
    return this.auth.revoke(user, mcpGrantId);
  }

  @ApiOperation({
    summary: 'List my coaches, and whose AI assistants may use my data',
  })
  @Get('coaches')
  listCoaches(@JwtUser() user: AuthUser): Promise<McpCoachAccessDto[]> {
    return this.coachAccess.list(user);
  }

  @ApiOperation({
    summary: "Let one coach's AI assistants use my data",
    description:
      'To read and to write, as the coach can in the app. It ends when the athlete withdraws it or the coaching does.',
  })
  @ApiResponse({ status: 200, description: 'The coaches after the change' })
  @ApiResponse({
    status: 404,
    description: 'Not found - this user does not coach the athlete',
  })
  @Put('coaches/:coachUserId')
  allowCoach(
    @JwtUser() user: AuthUser,
    @Param('coachUserId', ParseIntPipe) coachUserId: number,
  ): Promise<McpCoachAccessDto[]> {
    return this.coachAccess.allow(user, coachUserId);
  }

  @ApiOperation({
    summary: "Stop a coach's AI assistants from using my data",
    description: 'Takes effect on their next request.',
  })
  @ApiResponse({ status: 200, description: 'The coaches after the change' })
  @Delete('coaches/:coachUserId')
  withdrawCoach(
    @JwtUser() user: AuthUser,
    @Param('coachUserId', ParseIntPipe) coachUserId: number,
  ): Promise<McpCoachAccessDto[]> {
    return this.coachAccess.withdraw(user, coachUserId);
  }
}
