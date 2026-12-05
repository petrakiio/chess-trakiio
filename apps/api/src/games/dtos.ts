import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateGameDto {
  @IsIn(['CLASSIC', 'RAPID', 'AI'])
  mode!: 'CLASSIC' | 'RAPID' | 'AI';

  @IsInt()
  @Min(60000)
  @Max(28800000)
  timeMs!: number;

  @IsOptional()
  @IsString()
  side?: 'white' | 'black';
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
