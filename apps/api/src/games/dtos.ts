import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateGameDto {
  @IsIn(['CLASSIC', 'RAPID', 'AI'])
  mode!: 'CLASSIC' | 'RAPID' | 'AI';

  @IsInt()
  @Min(0)
  @Max(28800000)
  timeMs!: number;

  @IsOptional()
  @IsIn(['white', 'black', 'random'])
  side?: 'white' | 'black' | 'random';

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(2800)
  difficulty?: number;

  @IsOptional()
  @IsBoolean()
  trainerMode?: boolean;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(2800)
  trainerPlayerRating?: number;

  @IsOptional()
  @IsIn(['BRIEF', 'STANDARD', 'DETAILED'])
  trainerDetail?: 'BRIEF' | 'STANDARD' | 'DETAILED';

  @IsOptional()
  @IsIn(['RARE', 'OCCASIONAL', 'FREQUENT'])
  trainerHintFrequency?: 'RARE' | 'OCCASIONAL' | 'FREQUENT';

  @IsOptional()
  @IsBoolean()
  trainerShowEvaluation?: boolean;
}

export class TrainingAttemptDto {
  @IsString()
  gameId!: string;

  @IsInt()
  @Min(0)
  @Max(1000000)
  ply!: number;

  @IsString()
  moveUci!: string;

  @IsInt()
  @Min(0)
  @Max(3600000)
  elapsedMs!: number;
}

export class MoveDto {
  @IsString()
  from!: string;

  @IsString()
  to!: string;

  @IsOptional()
  @IsIn(['q', 'r', 'b', 'n'])
  promotion?: 'q' | 'r' | 'b' | 'n';
}
