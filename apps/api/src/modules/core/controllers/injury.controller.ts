import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { Athlete } from '@openathlete/database';
import {
  AthleteInjury,
  CreateInjuryDto,
  INJURY_STATUS,
  UpdateInjuryDto,
  createInjuryDtoSchema,
  updateInjuryDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { InjuryService } from '../services/injury.service';

@ApiTags('Injury')
@Controller('injury')
export class InjuryController {
  constructor(private injuryService: InjuryService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary: 'Get all injuries for an athlete',
    description:
      "Retrieves all injury entries for an athlete. Injuries are ordered by most recently updated first. Injuries are typically extracted automatically from activity feedback using AI, but can also be manually created. Each injury includes location (body part), pain score (0.0 to 1.0), context description, status (WORSENING, IMPROVING, STABLE, RESOLVED), and optionally the source activity ID if extracted from feedback. If no athleteId is provided, uses the authenticated user's athlete. Uses CASL authorization to verify that the user has read access to the athlete.",
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    example: 1,
    required: false,
  })
  @ApiResponse({
    status: 200,
    description: 'List of injuries retrieved successfully',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          athleteInjuryId: {
            type: 'number',
            description: 'Unique identifier for the injury entry',
            example: 1,
          },
          athleteId: {
            type: 'number',
            description: 'ID of the athlete this injury belongs to',
            example: 1,
          },
          location: {
            type: 'string',
            description:
              'Body part location of the injury (e.g., "genou gauche", "mollet droit", "épaule")',
            example: 'genou gauche',
          },
          painScore: {
            type: 'number',
            description: 'Pain score from 0.0 (no pain) to 1.0 (severe pain)',
            example: 0.6,
            minimum: 0,
            maximum: 1,
          },
          context: {
            type: 'string',
            description:
              'Brief description of the injury from athlete feedback or notes',
            example:
              'Douleur au genou gauche pendant la course, surtout en descente',
          },
          status: {
            type: 'string',
            enum: Object.values(INJURY_STATUS),
            description:
              'Injury status: WORSENING (pain increased, getting worse), IMPROVING (pain decreased, healing), STABLE (unchanged), RESOLVED (pain gone, healed)',
            example: 'IMPROVING',
          },
          sourceActivityId: {
            type: 'number',
            nullable: true,
            description:
              'ID of the activity (event_activity) from which this injury was extracted. Null if manually created.',
            example: 123,
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            description: 'Date and time when the injury was first recorded',
            example: '2024-01-15T10:30:00.000Z',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            description: 'Date and time when the injury was last updated',
            example: '2024-01-20T14:45:00.000Z',
          },
        },
        required: [
          'athleteInjuryId',
          'athleteId',
          'location',
          'painScore',
          'context',
          'status',
          'createdAt',
          'updatedAt',
        ],
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - user does not have read access to this athlete',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - athlete not found',
  })
  getInjuries(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteInjury[]> {
    return this.injuryService.getInjuries(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post()
  @ApiOperation({
    summary: 'Record an injury by hand',
    description:
      'Adds an entry to the injury log, for an injury the athlete reports anywhere else than in activity feedback: a message to their coach, a visit to the physio, something they simply want to track. Pain is given out of 10, as the athlete says it, and stored on the 0.0 to 1.0 scale that the entries extracted from feedback use; it comes back on that scale. Every call adds one row: recording the same body part twice gives two entries, as an extraction per activity does today. An entry is independent of a period on the calendar (POST /cycle with kind INJURY): the log holds the pain and the status, a period blocks training on the calendar. Uses CASL authorization to verify that the user can change the athlete.',
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    example: 1,
    required: false,
  })
  @ApiBody({
    description: 'Injury entry to add',
    schema: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description: 'Body part (1-100 characters)',
          example: 'Achilles left',
          minLength: 1,
          maxLength: 100,
        },
        painOutOf10: {
          type: 'number',
          description: 'Pain as the athlete says it, 0 (none) to 10 (severe)',
          example: 4,
          minimum: 0,
          maximum: 10,
        },
        status: {
          type: 'string',
          enum: Object.values(INJURY_STATUS),
          description: 'Defaults to STABLE',
          example: 'STABLE',
        },
        context: {
          type: 'string',
          description:
            'What happened, what makes it worse (at most 2000 characters)',
          example: 'Sore since the Sunday long run, worse uphill',
          maxLength: 2000,
        },
      },
      required: ['location', 'painOutOf10'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Injury entry recorded successfully',
    schema: {
      type: 'object',
      properties: {
        athleteInjuryId: { type: 'number', example: 12 },
        athleteId: { type: 'number', example: 1 },
        location: { type: 'string', example: 'Achilles left' },
        painScore: {
          type: 'number',
          description: 'On the stored scale: 0.0 to 1.0',
          example: 0.4,
        },
        context: { type: 'string', example: 'Sore since the Sunday long run' },
        status: { type: 'string', enum: Object.values(INJURY_STATUS) },
        sourceActivityId: {
          type: 'number',
          nullable: true,
          example: null,
          description: 'Null: this entry was not extracted from an activity',
        },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - invalid location, pain score or context',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - user cannot change this athlete',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - athlete not found',
  })
  createInjury(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createInjuryDtoSchema))
    dto: CreateInjuryDto,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteInjury> {
    return this.injuryService.createInjury(user, dto, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Patch(':athleteInjuryId')
  @ApiOperation({
    summary: 'Change an injury entry',
    description:
      'Changes the location, the pain score, the context or the status of one entry, e.g. to progress a status to RESOLVED once the pain is gone. Only the fields given are changed. Pain is given out of 10, as the athlete says it, and stored on the 0.0 to 1.0 scale; an unchanged scale comes back on the stored one. Uses CASL authorization to verify that the user can change the athlete the entry belongs to.',
  })
  @ApiParam({
    name: 'athleteInjuryId',
    type: Number,
    description: 'ID of the injury entry to change',
    example: 12,
  })
  @ApiBody({
    description: 'Fields to change (all optional)',
    schema: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description: 'Body part (1-100 characters)',
          example: 'Achilles left',
          minLength: 1,
          maxLength: 100,
        },
        painOutOf10: {
          type: 'number',
          description: 'Pain as the athlete says it, 0 (none) to 10 (severe)',
          example: 2,
          minimum: 0,
          maximum: 10,
        },
        status: {
          type: 'string',
          enum: Object.values(INJURY_STATUS),
          description: 'WORSENING, IMPROVING, STABLE or RESOLVED',
          example: 'RESOLVED',
        },
        context: {
          type: 'string',
          description: 'What changed, at most 2000 characters',
          example: 'Physio cleared it',
          maxLength: 2000,
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Injury entry changed successfully',
    schema: {
      type: 'object',
      properties: {
        athleteInjuryId: { type: 'number', example: 12 },
        athleteId: { type: 'number', example: 1 },
        location: { type: 'string', example: 'Achilles left' },
        painScore: {
          type: 'number',
          description: 'On the stored scale: 0.0 to 1.0',
          example: 0.2,
        },
        context: { type: 'string', example: 'Physio cleared it' },
        status: { type: 'string', enum: Object.values(INJURY_STATUS) },
        sourceActivityId: { type: 'number', nullable: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - invalid location, pain score or context',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - user cannot change the athlete this entry belongs to',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - no such injury entry',
  })
  updateInjury(
    @JwtUser() user: AuthUser,
    @Param('athleteInjuryId', ParseIntPipe)
    athleteInjuryId: AthleteInjury['athleteInjuryId'],
    @Body(new ZodValidationPipe(updateInjuryDtoSchema))
    dto: UpdateInjuryDto,
  ): Promise<AthleteInjury> {
    return this.injuryService.updateInjury(user, athleteInjuryId, dto);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Delete(':athleteInjuryId')
  @ApiOperation({
    summary: 'Delete an injury entry',
    description:
      'Removes an entry recorded by mistake from the injury log. The log holds reports rather than history, so a wrong row is deleted; an injury that is over is closed by changing its status to RESOLVED instead. Uses CASL authorization to verify that the user can change the athlete the entry belongs to.',
  })
  @ApiParam({
    name: 'athleteInjuryId',
    type: Number,
    description: 'ID of the injury entry to delete',
    example: 12,
  })
  @ApiResponse({
    status: 200,
    description: 'Injury entry deleted successfully',
    schema: {
      type: 'object',
      properties: { success: { type: 'boolean', example: true } },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - user cannot change the athlete this entry belongs to',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - no such injury entry',
  })
  deleteInjury(
    @JwtUser() user: AuthUser,
    @Param('athleteInjuryId', ParseIntPipe)
    athleteInjuryId: AthleteInjury['athleteInjuryId'],
  ): Promise<{ success: boolean }> {
    return this.injuryService.deleteInjury(user, athleteInjuryId);
  }
}
