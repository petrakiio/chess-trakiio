import { IsBoolean, IsOptional, IsString, IsUrl, Length, Matches } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Length(1, 40)
  displayName?: string | null;

  @IsOptional()
  @IsString()
  @Length(0, 280)
  bio?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  country?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 12)
  language?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  timezone?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  avatarUrl?: string | null;
}

export class UpdatePrivacyDto {
  @IsOptional()
  @IsBoolean()
  profilePublic?: boolean;

  @IsOptional()
  @IsBoolean()
  showCountry?: boolean;

  @IsOptional()
  @IsBoolean()
  showStatistics?: boolean;

  @IsOptional()
  @IsBoolean()
  showGameHistory?: boolean;

  @IsOptional()
  @IsBoolean()
  allowFriendRequests?: boolean;

  @IsOptional()
  @IsBoolean()
  allowGameInvitations?: boolean;
}

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsBoolean()
  inApp?: boolean;

  @IsOptional()
  @IsBoolean()
  email?: boolean;

  @IsOptional()
  @IsBoolean()
  friendRequests?: boolean;

  @IsOptional()
  @IsBoolean()
  gameInvitations?: boolean;

  @IsOptional()
  @IsBoolean()
  performanceReports?: boolean;

  @IsOptional()
  @IsBoolean()
  trainingReminders?: boolean;

  @IsOptional()
  @IsBoolean()
  friendOnline?: boolean;
}
