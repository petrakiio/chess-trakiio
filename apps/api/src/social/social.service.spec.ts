import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PresenceService } from './presence.service';
import { SocialService } from './social.service';

describe('SocialService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    userPrivacy: { findUnique: jest.fn() },
    friendship: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    gameInvitation: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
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

  it('creates a private invitation with the requested clock and color settings', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'friend', privacy: null });
    (prisma.friendship.findUnique as jest.Mock).mockResolvedValue({ id: 'friendship' });
    (prisma.gameInvitation.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.gameInvitation.create as jest.Mock).mockResolvedValue({ id: 'invitation' });
    (prisma.userNotificationPreference.findUnique as jest.Mock).mockResolvedValue({
      inApp: false,
      gameInvitations: true,
    });

    await service.sendGameInvitation('player', 'friend', {
      mode: 'RAPID',
      timeMs: 300000,
      incrementMs: 2000,
      senderColor: 'black',
    });

    expect(prisma.gameInvitation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        senderId: 'player',
        recipientId: 'friend',
        mode: 'RAPID',
        timeMs: 300000,
        incrementMs: 2000,
        senderColor: 'black',
      }),
    }));
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('creates an active private game for the assigned colors when accepting an invitation', async () => {
    (prisma.gameInvitation.findUnique as jest.Mock).mockResolvedValue({
      id: 'invitation',
      senderId: 'sender',
      recipientId: 'receiver',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      mode: 'CLASSIC',
      timeMs: 600_000,
      incrementMs: 0,
      senderColor: 'black',
    });
    (prisma.userPrivacy.findUnique as jest.Mock).mockResolvedValue(null);
    const game = { id: 'private-game', status: 'ACTIVE' };
    const transaction = {
      gameInvitation: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      game: { create: jest.fn().mockResolvedValue(game) },
    };
    (prisma.$transaction as jest.Mock).mockImplementation(
      (callback: (tx: typeof transaction) => Promise<typeof game>) => callback(transaction),
    );
    (prisma.userNotificationPreference.findUnique as jest.Mock).mockResolvedValue({
      inApp: false,
      gameInvitations: true,
    });

    await expect(service.acceptGameInvitation('receiver', 'invitation')).resolves.toBe(game);
    expect(transaction.game.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        whiteId: 'receiver',
        blackId: 'sender',
        isPrivate: true,
        status: 'ACTIVE',
      }),
    }));
  });
});
