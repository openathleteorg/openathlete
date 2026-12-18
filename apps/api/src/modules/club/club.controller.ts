import type { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  AcceptClubJoinLinkResponseDto,
  ClubAthleteParamsDto,
  ClubDetailDto,
  ClubIdParamsDto,
  ClubInvitationDto,
  ClubInvitationParamsDto,
  ClubJoinCodeParamsDto,
  ClubJoinLinkInfoDto,
  ClubJoinLinksDto,
  ClubJoinTokenParamsDto,
  ClubMemberParamsDto,
  ClubPlanCheckoutDto,
  ClubPlanPortalDto,
  ClubPlanUrlDto,
  ClubSummaryDto,
  CreateClubDto,
  InviteToClubDto,
  InviteToClubResultDto,
  OrganisationChangeDto,
  RotateClubJoinLinkDto,
  TransferClubDto,
  UpdateClubDto,
  UpdateClubJoinLinksDto,
  UpdateClubMemberDto,
  clubAthleteParamsSchema,
  clubHasRoom,
  clubIdParamsSchema,
  clubInvitationParamsSchema,
  clubJoinCodeParamsSchema,
  clubJoinTokenParamsSchema,
  clubMemberParamsSchema,
  clubPlanCheckoutSchema,
  clubPlanPortalSchema,
  createClubDtoSchema,
  inviteToClubDtoSchema,
  organisationChangeSchema,
  rotateClubJoinLinkDtoSchema,
  transferClubDtoSchema,
  updateClubDtoSchema,
  updateClubJoinLinksDtoSchema,
  updateClubMemberDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser } from 'src/modules/auth/decorators';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { UserTypeGuard } from 'src/modules/auth/guards';
import { ClubPlanService } from 'src/modules/subscription/services/club-plan.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { ClubExportService } from './club-export.service';
import { ClubInvitationService } from './club-invitation.service';
import { ClubJoinLinkService } from './club-join-link.service';
import { ClubSessionService } from './club-session.service';
import { ClubDetailCore, ClubService } from './club.service';

const NOT_A_MEMBER = {
  status: 404,
  description: 'No such club, or the user is not a member',
};

@ApiTags('Clubs')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('club')
export class ClubController {
  constructor(
    private readonly clubs: ClubService,
    private readonly joinLinks: ClubJoinLinkService,
    private readonly invitations: ClubInvitationService,
    private readonly sessions: ClubSessionService,
    private readonly features: FeatureAccessService,
    private readonly plans: ClubPlanService,
    private readonly exports: ClubExportService,
  ) {}

  /** The club with its members against the limits of its plan */
  private async withOpenness(club: ClubDetailCore): Promise<ClubDetailDto> {
    const [capacity, billing] = await Promise.all([
      this.features.clubCapacity(club.clubId),
      this.plans.billingOf(club.clubId, club.role),
    ]);
    return {
      ...club,
      capacity,
      billing,
      // Read by the apps installed before the limits
      acceptsMembers:
        capacity === null ||
        clubHasRoom(
          capacity.plan,
          'athlete',
          capacity.athletes,
          capacity.maxAthletes,
        ),
    };
  }

  @Get()
  @ApiOperation({
    summary: 'List my clubs',
    description: 'Every club the user belongs to, with their role in it.',
  })
  @ApiResponse({ status: 200, description: 'The clubs' })
  listMine(@JwtUser() user: AuthUser): Promise<ClubSummaryDto[]> {
    return this.clubs.listMine(user.userId);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a club',
    description:
      'Creates a club owned by the user, who gains the coach role if they did not have it.',
  })
  @ApiResponse({ status: 201, description: 'The new club' })
  async create(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createClubDtoSchema)) body: CreateClubDto,
  ): Promise<ClubSummaryDto> {
    // Free for everyone: a club is limited by its members, not its owner
    return this.clubs.create(user.userId, body);
  }

  @Get(':clubId')
  @ApiOperation({
    summary: 'Get a club and its members',
    description:
      'Staff see every member with their email; an assistant only the athletes they coach; an athlete only the staff, without emails.',
  })
  @ApiResponse({ status: 200, description: 'The club' })
  @ApiResponse(NOT_A_MEMBER)
  async get(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<ClubDetailDto> {
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Patch(':clubId')
  @ApiOperation({ summary: 'Rename or describe a club (admins)' })
  @ApiResponse({ status: 200, description: 'The updated club' })
  @ApiResponse({ status: 403, description: 'Not an admin of the club' })
  @ApiResponse(NOT_A_MEMBER)
  async update(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(updateClubDtoSchema)) body: UpdateClubDto,
  ): Promise<ClubDetailDto> {
    return this.withOpenness(
      await this.clubs.update(user.userId, params.clubId, body),
    );
  }

  @Delete(':clubId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete a club (owner)',
    description:
      "Removes the club, its groups, its sessions' dates to come and the coaching links it created. Members keep their accounts and data, and links coaches and athletes made themselves.",
  })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse(NOT_A_MEMBER)
  async delete(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<void> {
    await this.clubs.requireOwner(user.userId, params.clubId);
    // Billing first: if Stripe fails, the club is kept and can be deleted
    // again, instead of being gone and still paid for
    await this.plans.stopBilling(params.clubId);
    await this.sessions.stopAll(params.clubId);
    await this.clubs.delete(user.userId, params.clubId);
  }

  @Post(':clubId/subscription/checkout')
  @ApiOperation({
    summary: 'Start the payment of the Club plan (owner)',
    description:
      'Returns the Stripe payment page of the Club plan for this club: one year, renewed each year, by card or SEPA debit, invoiced to the club. Requires acceptTerms unless the payment page asks for the terms. 409 CLUB_PLAN_ACTIVE when the club already has the plan; 503 on an instance without billing or before Stripe has the price.',
  })
  @ApiResponse({ status: 201, description: 'The payment page' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse({ status: 409, description: 'The club already has the plan' })
  @ApiResponse({ status: 503, description: 'Nothing is sold here' })
  @ApiResponse(NOT_A_MEMBER)
  planCheckout(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(clubPlanCheckoutSchema))
    body: ClubPlanCheckoutDto,
  ): Promise<ClubPlanUrlDto> {
    return this.plans.checkout(user.userId, params.clubId, body);
  }

  @Post(':clubId/subscription/organisation')
  @ApiOperation({
    summary: 'Move the plan paid online to an Organisation tier (owner)',
    description:
      'From the Club plan, or to another tier: prorated at once, in the currency the plan is paid in. 400 TIER_TOO_SMALL for a tier below the club’s athletes; 404 NO_CLUB_PLAN without a plan paid online.',
  })
  @ApiResponse({ status: 201, description: 'The club, on its new tier' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse(NOT_A_MEMBER)
  async changeOrganisation(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(organisationChangeSchema))
    body: OrganisationChangeDto,
  ): Promise<ClubDetailDto> {
    await this.plans.changeOrganisation(user.userId, params.clubId, body);
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Throttle(RATE_LIMITS.dataExport)
  @Get(':clubId/export')
  @ApiOperation({
    summary: 'Download the full export of the club (owner)',
    description:
      'The club, its staff and athletes, and the sessions, activities and questionnaire answers of the athletes it follows, as one JSON file streamed as it is read. Owners of a club on Organisation, and of any club on an instance without billing.',
  })
  @ApiResponse({ status: 200, description: 'JSON file download' })
  @ApiResponse({
    status: 403,
    description: 'Not the owner, or no Organisation',
  })
  @ApiResponse(NOT_A_MEMBER)
  async exportClub(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Res() res: Response,
  ): Promise<void> {
    // Refused before the headers of the file are sent
    await this.exports.assertOwner(user.userId, params.clubId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="openathlete-club-${params.clubId}-${date}.json"`,
    );
    await this.exports.export(params.clubId, res);
  }

  @Post(':clubId/subscription/portal')
  @ApiOperation({
    summary: "Open the club's Stripe pages (owner)",
    description:
      'Invoices and payment method of the Club plan, on Stripe. 404 NO_CLUB_PLAN for a club that never paid online.',
  })
  @ApiResponse({ status: 201, description: 'The Stripe page' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse(NOT_A_MEMBER)
  planPortal(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(clubPlanPortalSchema)) body: ClubPlanPortalDto,
  ): Promise<ClubPlanUrlDto> {
    return this.plans.portal(user.userId, params.clubId, body.returnUrl);
  }

  @Post(':clubId/subscription/cancel')
  @ApiOperation({
    summary: 'Stop the renewal of the Club plan (owner)',
    description:
      'The plan runs to the end of the year paid for; the club then goes back to the free limits and keeps every member.',
  })
  @ApiResponse({ status: 201, description: 'The club, with its plan ending' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse(NOT_A_MEMBER)
  async planCancel(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<ClubDetailDto> {
    await this.plans.cancel(user.userId, params.clubId);
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Post(':clubId/subscription/resume')
  @ApiOperation({
    summary: 'Let the Club plan renew again (owner)',
    description: 'Undoes a cancellation, before the year paid for is over.',
  })
  @ApiResponse({ status: 201, description: 'The club, with its plan renewing' })
  @ApiResponse({ status: 403, description: 'Not the owner' })
  @ApiResponse(NOT_A_MEMBER)
  async planResume(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<ClubDetailDto> {
    await this.plans.resume(user.userId, params.clubId);
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Patch(':clubId/members/:userId')
  @ApiOperation({
    summary: "Change a member's role",
    description:
      'Admins change coaches, assistants and athletes; only the owner names or demotes admins. The coaching links follow at once.',
  })
  @ApiResponse({ status: 200, description: 'The updated club' })
  @ApiResponse({ status: 403, description: 'Not allowed for this member' })
  @ApiResponse(NOT_A_MEMBER)
  async updateMember(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubMemberParamsSchema))
    params: ClubMemberParamsDto,
    @Body(new ZodValidationPipe(updateClubMemberDtoSchema))
    body: UpdateClubMemberDto,
  ): Promise<ClubDetailDto> {
    await this.features.assertRoleChangeHasRoom(
      params.clubId,
      params.userId,
      body.role,
    );
    return this.withOpenness(
      await this.clubs.updateMemberRole(
        user.userId,
        params.clubId,
        params.userId,
        body.role,
      ),
    );
  }

  @Delete(':clubId/members/:userId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove a member, or leave the club',
    description:
      "With the user's own id, leaves the club; the owner transfers it first. The coaching links the club created for this member go.",
  })
  @ApiResponse({ status: 204, description: 'Removed' })
  @ApiResponse({ status: 400, description: 'The owner cannot leave' })
  @ApiResponse({ status: 403, description: 'Not allowed for this member' })
  @ApiResponse(NOT_A_MEMBER)
  async removeMember(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubMemberParamsSchema))
    params: ClubMemberParamsDto,
  ): Promise<void> {
    await this.clubs.removeMember(user.userId, params.clubId, params.userId);
  }

  @Post(':clubId/athletes/:athleteId/follow')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Follow an athlete of the club individually',
    description:
      "Opens the athlete's calendar, metrics and messages to this coach. A club's collective sessions need nothing; each athlete followed counts in the coach's own limit, and the sixth may start their Coach trial.",
  })
  @ApiResponse({ status: 200, description: 'The updated club' })
  @ApiResponse({
    status: 403,
    description:
      'The club does not let this member follow this athlete, or ATHLETE_LIMIT_REACHED',
  })
  @ApiResponse(NOT_A_MEMBER)
  async followAthlete(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubAthleteParamsSchema))
    params: ClubAthleteParamsDto,
  ): Promise<ClubDetailDto> {
    // An Organisation pays for its coaches' follows: no coach limit there
    const counts = await this.features.followCountsInLimit(params.clubId);
    await this.clubs.follow(user.userId, params.clubId, params.athleteId, () =>
      counts
        ? this.features.assertCanAddAthlete(user.userId, params.athleteId)
        : Promise.resolve(),
    );
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Delete(':clubId/athletes/:athleteId/follow')
  @ApiOperation({
    summary: 'Stop following an athlete of the club individually',
    description:
      'Only what the club opened: a link the coach and athlete made themselves stays.',
  })
  @ApiResponse({ status: 200, description: 'The updated club' })
  @ApiResponse(NOT_A_MEMBER)
  async unfollowAthlete(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubAthleteParamsSchema))
    params: ClubAthleteParamsDto,
  ): Promise<ClubDetailDto> {
    await this.clubs.unfollow(user.userId, params.clubId, params.athleteId);
    return this.withOpenness(await this.clubs.get(user.userId, params.clubId));
  }

  @Post(':clubId/transfer')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Hand the club to another coach (owner)',
    description: 'The new owner must be staff; the previous one becomes admin.',
  })
  @ApiResponse({ status: 200, description: 'The updated club' })
  @ApiResponse(NOT_A_MEMBER)
  async transfer(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(transferClubDtoSchema)) body: TransferClubDto,
  ): Promise<ClubDetailDto> {
    const club = await this.clubs.transfer(
      user.userId,
      params.clubId,
      body.userId,
    );
    // The invoices of the club's plan now go to its new owner
    const owner = club.members.find((member) => member.role === 'OWNER');
    if (owner?.email) {
      await this.plans.ownerChanged(params.clubId, owner.email);
    }
    return this.withOpenness(club);
  }

  @Get(':clubId/join-links')
  @ApiOperation({
    summary: "Get the club's join links (admins)",
    description:
      'One link for athletes, one for coaches. Created on the first call.',
  })
  @ApiResponse({ status: 200, description: 'The links' })
  @ApiResponse({ status: 403, description: 'Not an admin of the club' })
  @ApiResponse(NOT_A_MEMBER)
  getJoinLinks(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<ClubJoinLinksDto> {
    return this.joinLinks.getLinks(user.userId, params.clubId);
  }

  @Patch(':clubId/join-links')
  @ApiOperation({
    summary: "Set when the club's links expire, and where athletes land",
    description:
      'An expiry date per link (null: never), and the group athletes joining through the link land in (null: none). Admins only.',
  })
  @ApiResponse({ status: 200, description: 'The links' })
  @ApiResponse(NOT_A_MEMBER)
  async updateJoinLinks(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(updateClubJoinLinksDtoSchema))
    body: UpdateClubJoinLinksDto,
  ): Promise<ClubJoinLinksDto> {
    return this.joinLinks.updateLinks(user.userId, params.clubId, body);
  }

  @Post(':clubId/invitations')
  @ApiOperation({
    summary: 'Invite a list of people by email (admins)',
    description:
      'Each person gets an email with their own link, used once. Athletes land in the group named for them, created if the club has none by that name. Members, people already invited and repeated emails are skipped.',
  })
  @ApiResponse({
    status: 201,
    description: 'How many were invited, and who was skipped',
  })
  @ApiResponse(NOT_A_MEMBER)
  async invite(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(inviteToClubDtoSchema)) body: InviteToClubDto,
  ): Promise<InviteToClubResultDto> {
    // A full club is told at once, not one refused link at a time
    await this.features.assertClubHasRoom(
      params.clubId,
      body.role === 'ATHLETE' ? 'athlete' : 'staff',
    );
    return this.invitations.invite(user.userId, params.clubId, body);
  }

  @Get(':clubId/invitations')
  @ApiOperation({ summary: 'List the invitations not yet used (admins)' })
  @ApiResponse({
    status: 200,
    description: 'Pending invitations, newest first',
  })
  @ApiResponse(NOT_A_MEMBER)
  listInvitations(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
  ): Promise<ClubInvitationDto[]> {
    return this.invitations.listPending(user.userId, params.clubId);
  }

  @Post(':clubId/invitations/:clubInvitationId/resend')
  @HttpCode(204)
  @ApiOperation({ summary: 'Send an invitation email again (admins)' })
  @ApiResponse({ status: 204, description: 'Sent' })
  @ApiResponse({ status: 404, description: 'No such pending invitation' })
  async resendInvitation(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubInvitationParamsSchema))
    params: ClubInvitationParamsDto,
  ): Promise<void> {
    await this.invitations.resend(
      user.userId,
      params.clubId,
      params.clubInvitationId,
    );
  }

  @Delete(':clubId/invitations/:clubInvitationId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancel an invitation: its link stops working' })
  @ApiResponse({ status: 204, description: 'Canceled' })
  @ApiResponse({ status: 404, description: 'No such pending invitation' })
  async revokeInvitation(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubInvitationParamsSchema))
    params: ClubInvitationParamsDto,
  ): Promise<void> {
    await this.invitations.revoke(
      user.userId,
      params.clubId,
      params.clubInvitationId,
    );
  }

  @Post(':clubId/join-links/rotate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Replace one of the join links (admins)',
    description: 'The previous link stops working; members stay members.',
  })
  @ApiResponse({ status: 200, description: 'The links' })
  @ApiResponse(NOT_A_MEMBER)
  async rotateJoinLink(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubIdParamsSchema)) params: ClubIdParamsDto,
    @Body(new ZodValidationPipe(rotateClubJoinLinkDtoSchema))
    body: RotateClubJoinLinkDto,
  ): Promise<ClubJoinLinksDto> {
    return this.joinLinks.rotate(user.userId, params.clubId, body.kind);
  }
}

@ApiTags('Clubs')
@Controller('club-join')
export class ClubJoinController {
  constructor(private readonly joinLinks: ClubJoinLinkService) {}

  // Public, and reveals whether a code exists: limited like account lookups
  @Throttle(RATE_LIMITS.accountLookup)
  @Get('code/:code')
  @ApiOperation({
    summary: 'Find the club link a short code stands for',
    description: 'Public. Returns the athlete link token, to open its page.',
  })
  @ApiResponse({ status: 200, description: 'The token' })
  @ApiResponse({ status: 404, description: 'Unknown or expired code' })
  resolveCode(
    @Param(new ZodValidationPipe(clubJoinCodeParamsSchema))
    params: ClubJoinCodeParamsDto,
  ): Promise<{ token: string }> {
    return this.joinLinks.resolveCode(params.code);
  }

  // Public, and reveals whether a link exists: limited like account lookups
  @Throttle(RATE_LIMITS.accountLookup)
  @Get(':token')
  @ApiOperation({
    summary: 'Describe a club join link',
    description:
      'Public. The club name, the role the link gives, and the staff who will see an athlete’s training (first name and last initial).',
  })
  @ApiResponse({ status: 200, description: 'The club behind the link' })
  @ApiResponse({ status: 404, description: 'Unknown or revoked link' })
  getPublicInfo(
    @Param(new ZodValidationPipe(clubJoinTokenParamsSchema))
    params: ClubJoinTokenParamsDto,
  ): Promise<ClubJoinLinkInfoDto> {
    return this.joinLinks.getPublicInfo(params.token);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.accountLookup)
  @Post(':token/accept')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Join a club through one of its links',
    description:
      'Makes the user a member, as athlete or coach depending on the link. Succeeds without change for a member.',
  })
  @ApiResponse({ status: 200, description: 'Joined, or already a member' })
  @ApiResponse({ status: 404, description: 'Unknown or revoked link' })
  accept(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(clubJoinTokenParamsSchema))
    params: ClubJoinTokenParamsDto,
  ): Promise<AcceptClubJoinLinkResponseDto> {
    return this.joinLinks.accept(user.userId, params.token);
  }
}
