import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PresenceService } from './presence.service';

@Injectable()
export class SocialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presence: PresenceService,
  ) {}

  async searchUsers(userId: string, query: string) {
    const term = query.trim();
    if (term.length < 2) return [];
    const users = await this.prisma.user.findMany({
      where: {
        id: { not: userId },
        OR: [
          { username: { contains: term } },
          { profile: { is: { displayName: { contains: term } } } },
        ],
      },
      take: 40,
      select: {
        id: true,
        username: true,
        privacy: { select: { profilePublic: true, allowFriendRequests: true } },
        profile: { select: { displayName: true, avatarUrl: true, rapidRating: true } },
      },
      orderBy: { username: 'asc' },
    });
    return users
      .filter((user) => user.privacy?.profilePublic !== false)
      .slice(0, 20)
      .map(({ privacy, ...user }) => ({ ...user, canRequestFriend: privacy?.allowFriendRequests !== false }));
  }

  async sendFriendRequest(senderId: string, receiverId: string) {
    if (senderId === receiverId) throw new ConflictException('Não é possível adicionar a própria conta');
    const receiver = await this.prisma.user.findUnique({
      where: { id: receiverId },
      select: {
        id: true,
        username: true,
        privacy: { select: { allowFriendRequests: true } },
      },
    });
    if (!receiver) throw new NotFoundException('Jogador não encontrado');
    if (receiver.privacy?.allowFriendRequests === false) {
      throw new ForbiddenException('Este jogador não aceita solicitações de amizade');
    }

    const [lowId, highId] = senderId < receiverId ? [senderId, receiverId] : [receiverId, senderId];
    if (await this.prisma.friendship.findUnique({ where: { userLowId_userHighId: { userLowId: lowId, userHighId: highId } } })) {
      throw new ConflictException('Vocês já são amigos');
    }

    const reverse = await this.prisma.friendRequest.findUnique({
      where: { senderId_receiverId: { senderId: receiverId, receiverId: senderId } },
    });
    if (reverse?.status === 'PENDING') {
      return this.acceptFriendRequest(senderId, reverse.id);
    }

    const existing = await this.prisma.friendRequest.findUnique({
      where: { senderId_receiverId: { senderId, receiverId } },
    });
    if (existing?.status === 'PENDING') throw new ConflictException('Solicitação já enviada');
    const request = existing
      ? await this.prisma.friendRequest.update({
        where: { id: existing.id },
        data: { status: 'PENDING' },
      })
      : await this.prisma.friendRequest.create({ data: { senderId, receiverId } });

    await this.notify(receiverId, 'FRIEND_REQUEST', 'Nova solicitação de amizade', 'Você recebeu uma solicitação de amizade.', request.id, 'friendRequests');
    return request;
  }

  async friendRequests(userId: string) {
    return this.prisma.friendRequest.findMany({
      where: {
        status: 'PENDING',
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      include: {
        sender: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } } },
        receiver: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async acceptFriendRequest(userId: string, requestId: string) {
    const request = await this.prisma.friendRequest.findUnique({ where: { id: requestId } });
    if (!request || request.receiverId !== userId || request.status !== 'PENDING') {
      throw new NotFoundException('Solicitação pendente não encontrada');
    }
    const [userLowId, userHighId] = request.senderId < request.receiverId
      ? [request.senderId, request.receiverId]
      : [request.receiverId, request.senderId];
    await this.prisma.$transaction([
      this.prisma.friendRequest.update({ where: { id: request.id }, data: { status: 'ACCEPTED' } }),
      this.prisma.friendship.create({ data: { userLowId, userHighId } }),
    ]);
    await this.notify(request.senderId, 'FRIEND_ACCEPTED', 'Solicitação aceita', 'Sua solicitação de amizade foi aceita.', request.id, 'friendRequests');
    return { accepted: true };
  }

  async declineFriendRequest(userId: string, requestId: string) {
    const result = await this.prisma.friendRequest.updateMany({
      where: { id: requestId, receiverId: userId, status: 'PENDING' },
      data: { status: 'DECLINED' },
    });
    if (!result.count) throw new NotFoundException('Solicitação pendente não encontrada');
    return { declined: true };
  }

  async cancelFriendRequest(userId: string, requestId: string) {
    const result = await this.prisma.friendRequest.updateMany({
      where: { id: requestId, senderId: userId, status: 'PENDING' },
      data: { status: 'CANCELED' },
    });
    if (!result.count) throw new NotFoundException('Solicitação pendente não encontrada');
    return { canceled: true };
  }

  async friends(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
      include: {
        userLow: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true, rapidRating: true } } } },
        userHigh: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true, rapidRating: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(({ userLow, userHigh }) => {
      const friend = userLow.id === userId ? userHigh : userLow;
      return { ...friend, online: this.presence.online(friend.id) };
    });
  }

  async friendIds(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
      select: { userLowId: true, userHighId: true },
    });
    return rows.map(({ userLowId, userHighId }) => userLowId === userId ? userHighId : userLowId);
  }

  async removeFriend(userId: string, friendId: string) {
    const [userLowId, userHighId] = userId < friendId ? [userId, friendId] : [friendId, userId];
    const result = await this.prisma.friendship.deleteMany({ where: { userLowId, userHighId } });
    if (!result.count) throw new NotFoundException('Amizade não encontrada');
    return { removed: true };
  }

  async notifications(userId: string) {
    return this.prisma.notification.findMany({
      where: { recipientId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id: notificationId, recipientId: userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Notificação não encontrada');
    return { read: true };
  }

  async markAllNotificationsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { recipientId: userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { count: result.count };
  }

  private async notify(
    recipientId: string,
    type: 'FRIEND_REQUEST' | 'FRIEND_ACCEPTED',
    title: string,
    body: string,
    resourceId: string,
    preference: 'friendRequests',
  ) {
    const settings = await this.prisma.userNotificationPreference.findUnique({
      where: { userId: recipientId },
      select: { inApp: true, [preference]: true },
    });
    if (settings?.inApp === false || settings?.[preference] === false) return;
    await this.prisma.notification.create({
      data: { recipientId, type, title, body, resourceId },
    });
  }
}
