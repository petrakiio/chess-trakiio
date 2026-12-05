import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { SocialService } from './social.service';
import { CreateGameInvitationDto } from './social.dto';

@Controller('social')
export class SocialController {
  constructor(
    private readonly social: SocialService,
    private readonly auth: AuthService,
  ) {}

  private async userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    return payload.sub;
  }

  @Get('users')
  async searchUsers(
    @Headers() headers: Record<string, string | undefined>,
    @Query('q') query = '',
  ) {
    return this.social.searchUsers(await this.userId(headers), query);
  }

  @Get('friends')
  async friends(@Headers() headers: Record<string, string | undefined>) {
    return this.social.friends(await this.userId(headers));
  }

  @Delete('friends/:userId')
  async removeFriend(
    @Headers() headers: Record<string, string | undefined>,
    @Param('userId') friendId: string,
  ) {
    return this.social.removeFriend(await this.userId(headers), friendId);
  }

  @Get('friend-requests')
  async friendRequests(@Headers() headers: Record<string, string | undefined>) {
    return this.social.friendRequests(await this.userId(headers));
  }

  @Post('friend-requests/:userId')
  async sendFriendRequest(
    @Headers() headers: Record<string, string | undefined>,
    @Param('userId') receiverId: string,
  ) {
    return this.social.sendFriendRequest(await this.userId(headers), receiverId);
  }

  @Post('friend-requests/:id/accept')
  async acceptFriendRequest(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') requestId: string,
  ) {
    return this.social.acceptFriendRequest(await this.userId(headers), requestId);
  }

  @Post('friend-requests/:id/decline')
  async declineFriendRequest(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') requestId: string,
  ) {
    return this.social.declineFriendRequest(await this.userId(headers), requestId);
  }

  @Post('friend-requests/:id/cancel')
  async cancelFriendRequest(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') requestId: string,
  ) {
    return this.social.cancelFriendRequest(await this.userId(headers), requestId);
  }

  @Get('game-invitations')
  async gameInvitations(@Headers() headers: Record<string, string | undefined>) {
    return this.social.gameInvitations(await this.userId(headers));
  }

  @Post('game-invitations/:userId')
  async sendGameInvitation(
    @Headers() headers: Record<string, string | undefined>,
    @Param('userId') recipientId: string,
    @Body() dto: CreateGameInvitationDto,
  ) {
    return this.social.sendGameInvitation(await this.userId(headers), recipientId, dto);
  }

  @Post('game-invitations/:id/accept')
  async acceptGameInvitation(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') invitationId: string,
  ) {
    return this.social.acceptGameInvitation(await this.userId(headers), invitationId);
  }

  @Post('game-invitations/:id/decline')
  async declineGameInvitation(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') invitationId: string,
  ) {
    return this.social.declineGameInvitation(await this.userId(headers), invitationId);
  }

  @Post('game-invitations/:id/cancel')
  async cancelGameInvitation(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') invitationId: string,
  ) {
    return this.social.cancelGameInvitation(await this.userId(headers), invitationId);
  }

  @Get('notifications')
  async notifications(@Headers() headers: Record<string, string | undefined>) {
    return this.social.notifications(await this.userId(headers));
  }

  @Patch('notifications/read-all')
  async markAllNotificationsRead(@Headers() headers: Record<string, string | undefined>) {
    return this.social.markAllNotificationsRead(await this.userId(headers));
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') notificationId: string,
  ) {
    return this.social.markNotificationRead(await this.userId(headers), notificationId);
  }
}
