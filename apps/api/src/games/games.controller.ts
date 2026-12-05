import { Body, Controller, Get, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { CreateGameDto, MoveDto } from './dtos';
import { GamesService } from './games.service';

@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService, private readonly auth: AuthService) {}

  private userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = this.auth.verifyAccess(authorization.slice(7));
    return payload.sub as string;
  }

  @Post()
  create(@Headers() headers: Record<string, string | undefined>, @Body() dto: CreateGameDto) {
    return this.games.create(this.userId(headers), dto);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.games.findOne(id);
  }

  @Post(':id/moves')
  move(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string, @Body() dto: MoveDto) {
    return this.games.move(id, this.userId(headers), dto);
  }
}
