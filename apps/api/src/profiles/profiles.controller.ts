import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UnauthorizedException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { AccessTokenGuard } from './access-token.guard';
import {
  UpdateNotificationPreferencesDto,
  UpdateBoardPreferencesDto,
  UpdatePrivacyDto,
  UpdateProfileDto,
} from './profile.dto';
import { ProfilesService } from './profiles.service';

type AuthenticatedRequest = Request & { userId: string };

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

  @Patch('me/board-preferences')
  updateBoardPreferences(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: UpdateBoardPreferencesDto,
  ) {
    return this.userId(headers).then((userId) => this.profiles.updateBoardPreferences(userId, dto));
  }

  @Get('me/board-preferences')
  boardPreferences(@Headers() headers: Record<string, string | undefined>) {
    return this.userId(headers).then((userId) => this.profiles.boardPreferences(userId));
  }

  @Post('me/avatar')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(AccessTokenGuard)
  @UseInterceptors(FileInterceptor('avatar', {
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(new BadRequestException('Use uma imagem JPEG, PNG ou WebP.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  uploadAvatar(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.profiles.uploadAvatar(request.userId, file);
  }

  @Delete('me/avatar')
  async removeAvatar(@Headers() headers: Record<string, string | undefined>) {
    return this.profiles.removeAvatar(await this.userId(headers));
  }

  @Get(':username')
  publicProfile(@Param('username') username: string) {
    return this.profiles.publicProfile(username);
  }
}
