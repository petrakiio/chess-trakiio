import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { GamesModule } from './games/games.module';
import { StockfishModule } from './stockfish/stockfish.module';
import { CoursesModule } from './courses/courses.module';
import { ProfilesModule } from './profiles/profiles.module';
import { SocialModule } from './social/social.module';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    StockfishModule,
    GamesModule,
    CoursesModule,
    ProfilesModule,
    SocialModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
