import { Module } from '@nestjs/common';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { AuthModule } from '../auth/auth.module';
import { GamesGateway } from './games.gateway';
import { StockfishModule } from '../stockfish/stockfish.module';
import { SocialModule } from '../social/social.module';

@Module({
  imports: [AuthModule, StockfishModule, SocialModule],
  controllers: [GamesController],
  providers: [GamesService, GamesGateway],
})
export class GamesModule {}
