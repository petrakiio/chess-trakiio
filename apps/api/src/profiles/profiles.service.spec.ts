import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProfilesService } from './profiles.service';

describe('ProfilesService', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    userPrivacy: { upsert: jest.fn() },
    userNotificationPreference: { upsert: jest.fn() },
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
});
