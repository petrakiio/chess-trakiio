import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class CreateGameInvitationDto {
  @IsIn(['CLASSIC', 'RAPID', 'UNTIMED'])
  mode!: 'CLASSIC' | 'RAPID' | 'UNTIMED';

  @IsInt()
  @Min(0)
  @Max(28800000)
  timeMs!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60000)
  incrementMs?: number;

  @IsOptional()
  @IsIn(['white', 'black', 'random'])
  senderColor?: 'white' | 'black' | 'random';

  @IsOptional()
  @IsString()
  @Length(1, 280)
  message?: string;
}
