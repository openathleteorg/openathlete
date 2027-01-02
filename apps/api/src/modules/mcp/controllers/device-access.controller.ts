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
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  CreateDeviceAccessDto,
  DeviceAccess,
  DeviceAccessToken,
  createDeviceAccessDtoSchema,
} from '@openathlete/shared';

import { JwtUser } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { DeviceAccessService } from '../auth/device-access.service';

/** The user's devices that send Apple Health data without a session */
@ApiTags('Device access')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('device-access')
export class DeviceAccessController {
  constructor(private readonly devices: DeviceAccessService) {}

  @ApiOperation({ summary: 'Devices that send data without a session' })
  @Get()
  list(@JwtUser() user: AuthUser): Promise<DeviceAccess[]> {
    return this.devices.list(user);
  }

  @ApiOperation({
    summary: 'Let a device send Apple Health data without a session',
    description:
      'Returns a token valid 30 days, shown once, accepted by POST /activity-import/apple-health and POST /metric/apple-health only. `deviceId` is a random UUID the app keeps: the same one again replaces the access and its token. Up to 20 devices.',
  })
  @ApiResponse({ status: 201, description: 'The token' })
  @ApiResponse({ status: 400, description: 'Too many devices' })
  @Post()
  create(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createDeviceAccessDtoSchema))
    body: CreateDeviceAccessDto,
  ): Promise<DeviceAccessToken> {
    return this.devices.create(user, body);
  }

  @ApiOperation({
    summary: 'Renew the access of a device',
    description:
      'Returns a new token valid 30 days, even when the last one expired. The previous token works until the new one is used.',
  })
  @ApiResponse({ status: 201, description: 'The new token' })
  @ApiResponse({ status: 404, description: 'The access was removed' })
  @Post(':mcpGrantId/renew')
  renew(
    @JwtUser() user: AuthUser,
    @Param('mcpGrantId', ParseIntPipe) mcpGrantId: number,
  ): Promise<DeviceAccessToken> {
    return this.devices.renew(user, mcpGrantId);
  }

  @ApiOperation({ summary: 'Remove a device: it loses access at once' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @Delete(':mcpGrantId')
  @HttpCode(204)
  remove(
    @JwtUser() user: AuthUser,
    @Param('mcpGrantId', ParseIntPipe) mcpGrantId: number,
  ): Promise<void> {
    return this.devices.remove(user, mcpGrantId);
  }
}
