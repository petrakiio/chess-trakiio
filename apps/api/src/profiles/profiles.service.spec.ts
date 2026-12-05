import { BadRequestException, NotFoundException } from '@nestjs/common';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import { ProfilesService } from './profiles.service';

describe('ProfilesService', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    playerProfile: { upsert: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    userPrivacy: { upsert: jest.fn() },
    userNotificationPreference: { upsert: jest.fn() },
    boardPreferences: { upsert: jest.fn() },
  } as unknown as PrismaService;
  const service = new ProfilesService(prisma);

  beforeEach(() => jest.clearAllMocks());

  it('hides a profile marked private', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      username: 'private-player',
      profile: null,
      privacy: { profilePublic: false },
      createdAt: new Date(),
      gamesWhite: [],
      gamesBlack: [],
    });

    await expect(service.publicProfile('private-player')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('honors country and statistics privacy settings', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      username: 'player',
      profile: {
        displayName: 'Player',
        avatarUrl: null,
        bio: null,
        country: 'BR',
        classicRating: 1200,
        rapidRating: 1300,
        aiRating: 1400,
      },
      privacy: { profilePublic: true, showCountry: false, showStatistics: false, showGameHistory: false },
      createdAt: new Date('2026-01-01T00:00:00Z'),
      gamesWhite: [],
      gamesBlack: [],
    });

    await expect(service.publicProfile('player')).resolves.toMatchObject({
      profile: { country: null },
      statistics: null,
      gameHistoryVisible: false,
    });
  });

  it('returns a not-found error for an unknown account', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(service.publicProfile('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('persists validated board preferences for the authenticated user', async () => {
    const preferencePatch = {
      theme: 'wood',
      pieceSet: 'letters',
      animationSpeedMs: 300,
      coordinates: false,
      moveEffects: false,
    };
    const savedPreferences = { userId: 'player', ...preferencePatch };
    (prisma.boardPreferences.upsert as jest.Mock).mockResolvedValue(savedPreferences);

    await expect(service.updateBoardPreferences('player', preferencePatch)).resolves.toBe(savedPreferences);
    expect(prisma.boardPreferences.upsert).toHaveBeenCalledWith({
      where: { userId: 'player' },
      create: { userId: 'player', ...preferencePatch },
      update: preferencePatch,
    });
  });

  it('rejects invalid avatar image bytes', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'player', profile: null });
    const file = { buffer: Buffer.from('not an image') } as Express.Multer.File;

    await expect(service.uploadAvatar('player', file)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('converts an uploaded image to a bounded WebP avatar', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'player', profile: { avatarUrl: null } });
    (prisma.playerProfile.upsert as jest.Mock).mockImplementation(({ create, update }) =>
      Promise.resolve({ id: 'profile', ...create, ...update }),
    );
    const buffer = await sharp({
      create: { width: 40, height: 24, channels: 3, background: '#a8c74b' },
    }).png().toBuffer();
    const file = { buffer, mimetype: 'image/png' } as Express.Multer.File;
    let destination: string | undefined;

    try {
      const profile = await service.uploadAvatar('player', file);
      const filename = profile.avatarUrl?.split('/').pop();
      expect(filename).toMatch(/^[a-f0-9-]+\.webp$/);
      destination = join(process.cwd(), 'uploads', 'avatars', filename!);
      const metadata = await sharp(await readFile(destination)).metadata();
      expect(metadata.format).toBe('webp');
      expect(metadata.width).toBeLessThanOrEqual(512);
      expect(metadata.height).toBeLessThanOrEqual(512);
    } finally {
      if (destination) await rm(destination, { force: true });
    }
  });
});
