import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import {
  UpdateNotificationPreferencesDto,
  UpdatePrivacyDto,
  UpdateProfileDto,
} from './profile.dto';
import { ProfilesService } from './profiles.service';

@Controller('profiles')
export class ProfilesController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly auth: AuthService,
  ) {}

  private async userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    return payload.sub;
  }

  @Get('me/settings')
  async settings(@Headers() headers: Record<string, string | undefined>) {
    return this.profiles.settings(await this.userId(headers));
  }

  @Patch('me')
  updateProfile(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.userId(headers).then((userId) => this.profiles.updateProfile(userId, dto));
  }

  @Patch('me/privacy')
  updatePrivacy(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: UpdatePrivacyDto,
  ) {
    return this.userId(headers).then((userId) => this.profiles.updatePrivacy(userId, dto));
  }

  @Patch('me/notifications')
  updateNotifications(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.userId(headers).then((userId) =>
      this.profiles.updateNotificationPreferences(userId, dto),
    );
  }

  @Get(':username')
  publicProfile(@Param('username') username: string) {
    return this.profiles.publicProfile(username);
  }
}
