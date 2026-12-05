import { Module } from '@nestjs/common';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { AuthModule } from '../auth/auth.module';
import { GamesGateway } from './games.gateway';
import { StockfishModule } from '../stockfish/stockfish.module';

@Module({
  imports: [AuthModule, StockfishModule],
  controllers: [GamesController],
  providers: [GamesService, GamesGateway],
})
export class GamesModule {}
