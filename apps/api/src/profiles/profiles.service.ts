import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { PlayerProfile } from '@prisma/client';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import {
  UpdateNotificationPreferencesDto,
  UpdateBoardPreferencesDto,
  UpdatePrivacyDto,
  UpdateProfileDto,
} from './profile.dto';

@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  async settings(userId: string) {
    const [user, privacy, notificationPreferences, boardPreferences] = await Promise.all([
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
      this.prisma.boardPreferences.upsert({
        where: { userId },
        create: { userId },
        update: {},
      }),
    ]);
    if (!user) throw new NotFoundException('Conta não encontrada');
    return { ...user, privacy, notificationPreferences, boardPreferences };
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

  async boardPreferences(userId: string) {
    return this.prisma.boardPreferences.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
  }

  async updateBoardPreferences(userId: string, dto: UpdateBoardPreferencesDto) {
    return this.prisma.boardPreferences.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
  }

  async uploadAvatar(userId: string, file?: Express.Multer.File) {
    if (!file?.buffer?.length) throw new BadRequestException('Selecione uma imagem para o avatar.');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, profile: { select: { avatarUrl: true } } },
    });
    if (!user) throw new NotFoundException('Conta não encontrada');

    const image = sharp(file.buffer, { limitInputPixels: 40_000_000 });
    let processed: Buffer;
    try {
      const metadata = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) {
        throw new BadRequestException('Use uma imagem JPEG, PNG ou WebP não animada.');
      }
      processed = await image
        .rotate()
        .resize(512, 512, { fit: 'cover', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Arquivo de imagem inválido ou corrompido.');
    }

    const filename = `${randomUUID()}.webp`;
    const directory = join(process.cwd(), 'uploads', 'avatars');
    const destination = join(directory, filename);
    await mkdir(directory, { recursive: true });
    await writeFile(destination, processed, { flag: 'wx' });

    let profile: PlayerProfile;
    try {
      profile = await this.prisma.playerProfile.upsert({
        where: { userId },
        create: { userId, avatarUrl: `/uploads/avatars/${filename}` },
        update: { avatarUrl: `/uploads/avatars/${filename}` },
      });
    } catch (error) {
      await rm(destination, { force: true });
      throw error;
    }
    await this.deleteStoredAvatar(user.profile?.avatarUrl);
    return profile;
  }

  async removeAvatar(userId: string) {
    const profile = await this.prisma.playerProfile.findUnique({
      where: { userId },
      select: { avatarUrl: true },
    });
    if (!profile) throw new NotFoundException('Perfil não encontrado');
    await this.prisma.playerProfile.update({ where: { userId }, data: { avatarUrl: null } });
    await this.deleteStoredAvatar(profile.avatarUrl);
    return { removed: true };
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
          where: { status: { in: ['FINISHED', 'ABANDONED'] }, isPrivate: false },
          select: {
            id: true,
            mode: true,
            result: true,
            whiteId: true,
            blackId: true,
            updatedAt: true,
            black: { select: { username: true } },
          },
        },
        gamesBlack: {
          where: { status: { in: ['FINISHED', 'ABANDONED'] }, isPrivate: false },
          select: {
            id: true,
            mode: true,
            result: true,
            whiteId: true,
            blackId: true,
            updatedAt: true,
            white: { select: { username: true } },
          },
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
      gameHistory: user.privacy?.showGameHistory === false
        ? null
        : [
          ...user.gamesWhite.map((game) => ({
            id: game.id,
            mode: game.mode,
            result: game.result,
            updatedAt: game.updatedAt,
            opponent: game.black?.username ?? 'Stockfish',
          })),
          ...user.gamesBlack.map((game) => ({
            id: game.id,
            mode: game.mode,
            result: game.result,
            updatedAt: game.updatedAt,
            opponent: game.white?.username ?? 'Stockfish',
          })),
        ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 20),
    };
  }

  private async deleteStoredAvatar(avatarUrl: string | null | undefined) {
    const prefix = '/uploads/avatars/';
    if (!avatarUrl?.startsWith(prefix)) return;
    const filename = avatarUrl.slice(prefix.length);
    if (filename !== basename(filename) || !/^[a-f0-9-]+\.webp$/.test(filename)) return;
    await rm(join(process.cwd(), 'uploads', 'avatars', filename), { force: true });
  }
}
