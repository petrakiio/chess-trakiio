import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { CreateGameDto, MoveDto, TrainingAttemptDto } from './dtos';
import { GamesService } from './games.service';

@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService, private readonly auth: AuthService) {}

  private async userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    return payload.sub as string;
  }

  @Get('dashboard')
  async dashboard(@Headers() headers: Record<string, string | undefined>) {
    return this.games.dashboard(await this.userId(headers));
  }

  @Get('training/exercise')
  async trainingExercise(@Headers() headers: Record<string, string | undefined>) {
    return this.games.trainingExercise(await this.userId(headers));
  }

  @Get('training/progress')
  async trainerProgress(@Headers() headers: Record<string, string | undefined>) {
    return this.games.trainerProgress(await this.userId(headers));
  }

  @Post('training/attempt')
  async recordTraining(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: TrainingAttemptDto,
  ) {
    return this.games.answerTraining(
      await this.userId(headers),
      dto.gameId,
      dto.ply,
      dto.moveUci,
      dto.elapsedMs,
    );
  }

  @Get()
  async list(@Headers() headers: Record<string, string | undefined>) {
    return this.games.listForUser(await this.userId(headers));
  }

  @Post('matchmaking')
  async joinMatchmaking(@Headers() headers: Record<string, string | undefined>) {
    return this.games.joinMatchmaking(await this.userId(headers));
  }

  @Post()
  async create(@Headers() headers: Record<string, string | undefined>, @Body() dto: CreateGameDto) {
    return this.games.create(await this.userId(headers), dto);
  }

  @Get(':id')
  async findOne(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    return this.games.findOne(id, await this.userId(headers));
  }

  @Get(':id/review')
  async review(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    return this.games.review(id, await this.userId(headers));
  }

  @Get(':id/trainer')
  async trainerAnalysis(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
    @Query('level') level?: string,
  ) {
    const parsedLevel = level === undefined ? 0 : Number(level);
    if (!Number.isInteger(parsedLevel) || parsedLevel < 0 || parsedLevel > 3) {
      throw new BadRequestException('Nível de dica inválido');
    }
    return this.games.trainerAnalysis(id, await this.userId(headers), parsedLevel);
  }

  @Post(':id/resign')
  async resign(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    return this.games.resign(id, await this.userId(headers));
  }

  @Post(':id/engine/retry')
  async retryEngine(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
  ) {
    return this.games.retryEngineMove(id, await this.userId(headers));
  }

  @Post(':id/moves')
  async move(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string, @Body() dto: MoveDto) {
    return this.games.move(id, await this.userId(headers), dto);
  }

  @Post(':id/takeback')
  async takeback(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    return this.games.takeback(id, await this.userId(headers));
  }
}
