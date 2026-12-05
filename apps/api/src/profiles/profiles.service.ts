import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  UpdateNotificationPreferencesDto,
  UpdatePrivacyDto,
  UpdateProfileDto,
} from './profile.dto';

@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  async settings(userId: string) {
    const [user, privacy, notificationPreferences] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          username: true,
          emailVerified: true,
          profile: true,
          providers: { select: { provider: true } },
          createdAt: true,
        },
      }),
      this.prisma.userPrivacy.upsert({
        where: { userId },
        create: { userId },
        update: {},
      }),
      this.prisma.userNotificationPreference.upsert({
        where: { userId },
        create: { userId },
        update: {},
      }),
    ]);
    if (!user) throw new NotFoundException('Conta não encontrada');
    return { ...user, privacy, notificationPreferences };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, profile: { select: { id: true } } },
    });
    if (!user) throw new NotFoundException('Conta não encontrada');
    return this.prisma.playerProfile.upsert({
      where: { userId },
      create: { userId, ...dto, profileComplete: true },
      update: { ...dto, profileComplete: true },
    });
  }

  async updatePrivacy(userId: string, dto: UpdatePrivacyDto) {
    return this.prisma.userPrivacy.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
  }

  async updateNotificationPreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    return this.prisma.userNotificationPreference.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
  }

  async publicProfile(username: string) {
    const user = await this.prisma.user.findUnique({
      where: { username },
      select: {
        username: true,
        profile: true,
        privacy: true,
        createdAt: true,
        gamesWhite: {
          where: { status: 'FINISHED' },
          select: { result: true, whiteId: true },
        },
        gamesBlack: {
          where: { status: 'FINISHED' },
          select: { result: true, blackId: true },
        },
      },
    });
    if (!user || user.privacy?.profilePublic === false) {
      throw new NotFoundException('Perfil não encontrado');
    }

    let statistics: { played: number; wins: number; losses: number; draws: number } | null = null;
    if (user.privacy?.showStatistics !== false) {
      const games = [
        ...user.gamesWhite.map((game) => ({ result: game.result, side: 'white' as const })),
        ...user.gamesBlack.map((game) => ({ result: game.result, side: 'black' as const })),
      ];
      statistics = {
        played: games.length,
        wins: games.filter(({ result, side }) => result === (side === 'white' ? '1-0' : '0-1')).length,
        losses: games.filter(({ result, side }) => result === (side === 'white' ? '0-1' : '1-0')).length,
        draws: games.filter(({ result }) => result === '1/2-1/2').length,
      };
    }

    return {
      username: user.username,
      createdAt: user.createdAt,
      profile: user.profile && {
        displayName: user.profile.displayName,
        avatarUrl: user.profile.avatarUrl,
        bio: user.profile.bio,
        country: user.privacy?.showCountry === false ? null : user.profile.country,
        classicRating: user.profile.classicRating,
        rapidRating: user.profile.rapidRating,
        aiRating: user.profile.aiRating,
      },
      statistics,
      gameHistoryVisible: user.privacy?.showGameHistory !== false,
    };
  }
}
