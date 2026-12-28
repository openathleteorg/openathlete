import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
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
  type CreateWorkoutBlockDto,
  type RenameWorkoutBlockDto,
  createWorkoutBlockSchema,
  renameWorkoutBlockSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { WorkoutBlockService } from '../services/workout-block.service';

@ApiTags('Workout blocks')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('workout-block')
export class WorkoutBlockController {
  constructor(private readonly blocks: WorkoutBlockService) {}

  @Get()
  @ApiOperation({ summary: 'My saved workout blocks' })
  @ApiResponse({ status: 200, description: 'The blocks, by name' })
  list(@JwtUser() user: AuthUser) {
    return this.blocks.list(user);
  }

  @Post()
  @ApiOperation({ summary: 'Save steps as a block to reuse' })
  @ApiResponse({ status: 201, description: 'The block saved' })
  @ApiResponse({ status: 400, description: 'No name, or no valid step' })
  create(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createWorkoutBlockSchema))
    dto: CreateWorkoutBlockDto,
  ) {
    return this.blocks.create(user, dto);
  }

  @Patch(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Rename one of my blocks' })
  @ApiResponse({ status: 204, description: 'Renamed' })
  @ApiResponse({ status: 404, description: 'Not one of mine' })
  rename(
    @JwtUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(renameWorkoutBlockSchema))
    dto: RenameWorkoutBlockDto,
  ) {
    return this.blocks.rename(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete one of my blocks' })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'Not one of mine' })
  remove(@JwtUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.blocks.remove(user, id);
  }
}
