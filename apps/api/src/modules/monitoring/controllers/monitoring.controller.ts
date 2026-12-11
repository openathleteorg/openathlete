import {
  Controller,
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
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { MonitoringEpisodeService } from '../services/monitoring-episode.service';

@ApiTags('Coach')
@Controller('coach/athletes/:athleteId/monitoring')
export class MonitoringController {
  constructor(private readonly episodes: MonitoringEpisodeService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post('acknowledge')
  @HttpCode(200)
  @ApiOperation({
    summary: "Mark an athlete's current signals as seen",
    description:
      'The automatic alerts open for the athlete stay visible, faded, and leave the counts until a new one opens.',
  })
  @ApiParam({ name: 'athleteId', type: Number })
  @ApiResponse({ status: 200, description: 'How many alerts were marked' })
  @ApiResponse({ status: 404, description: 'Not an athlete the user coaches' })
  acknowledge(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
  ): Promise<{ acknowledged: number }> {
    return this.episodes.acknowledge(user.userId, athleteId);
  }
}
