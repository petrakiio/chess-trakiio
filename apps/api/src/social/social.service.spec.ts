import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PresenceService } from './presence.service';
import { SocialService } from './social.service';

describe('SocialService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    friendship: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    friendRequest: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
    userNotificationPreference: { findUnique: jest.fn() },
    notification: { create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  } as unknown as PrismaService;
  const presence = new PresenceService();
  const service = new SocialService(prisma, presence);

  beforeEach(() => jest.clearAllMocks());

  it('does not return profiles marked private in user search', async () => {
    (prisma.user.findMany as jest.Mock).mockResolvedValue([
      { id: 'public', username: 'public', privacy: { profilePublic: true }, profile: null },
      { id: 'private', username: 'private', privacy: { profilePublic: false }, profile: null },
    ]);

    await expect(service.searchUsers('me', 'player')).resolves.toEqual([
      { id: 'public', username: 'public', profile: null, canRequestFriend: true },
    ]);
  });

  it('rejects friend requests when the recipient disabled them', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'recipient',
      privacy: { allowFriendRequests: false },
    });

    await expect(service.sendFriendRequest('sender', 'recipient'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not create in-app notifications when the preference is disabled', async () => {
    (prisma.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'recipient', username: 'recipient', privacy: null });
    (prisma.friendship.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.friendRequest.findUnique as jest.Mock)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    (prisma.friendRequest.create as jest.Mock).mockResolvedValue({ id: 'request-1' });
    (prisma.userNotificationPreference.findUnique as jest.Mock)
      .mockResolvedValue({ inApp: false, friendRequests: true });

    await service.sendFriendRequest('sender', 'recipient');

    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('tracks multiple active connections for the same player', () => {
    presence.connect('player');
    presence.connect('player');
    presence.disconnect('player');
    expect(presence.online('player')).toBe(true);
    presence.disconnect('player');
    expect(presence.online('player')).toBe(false);
  });
});
