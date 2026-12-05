import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PresenceService } from './presence.service';
import { CreateGameInvitationDto } from './social.dto';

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

  async gameInvitations(userId: string) {
    await this.expireInvitations(userId);
    return this.prisma.gameInvitation.findMany({
      where: {
        status: 'PENDING',
        OR: [{ senderId: userId }, { recipientId: userId }],
      },
      include: {
        sender: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } } },
        recipient: { select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async sendGameInvitation(senderId: string, recipientId: string, dto: CreateGameInvitationDto) {
    if (senderId === recipientId) throw new ConflictException('Não é possível convidar a própria conta');
    if (dto.mode === 'UNTIMED' ? dto.timeMs !== 0 : dto.timeMs < 60000) {
      throw new BadRequestException('Informe um tempo válido para a modalidade escolhida');
    }
    if (dto.mode === 'UNTIMED' && (dto.incrementMs ?? 0) !== 0) {
      throw new BadRequestException('Partidas sem relógio não aceitam incremento');
    }
    const [recipient, friendship, existing] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: recipientId },
        select: { id: true, privacy: { select: { allowGameInvitations: true } } },
      }),
      this.prisma.friendship.findUnique({
        where: {
          userLowId_userHighId: {
            userLowId: senderId < recipientId ? senderId : recipientId,
            userHighId: senderId < recipientId ? recipientId : senderId,
          },
        },
        select: { id: true },
      }),
      this.prisma.gameInvitation.findFirst({
        where: { senderId, recipientId, status: 'PENDING', expiresAt: { gt: new Date() } },
        select: { id: true },
      }),
    ]);
    if (!recipient) throw new NotFoundException('Jogador não encontrado');
    if (recipient.privacy?.allowGameInvitations === false) {
      throw new ForbiddenException('Este jogador não aceita convites para partidas');
    }
    if (!friendship) throw new ForbiddenException('Convites privados estão disponíveis apenas para amigos');
    if (existing) throw new ConflictException('Já existe um convite pendente para este jogador');

    const invitation = await this.prisma.gameInvitation.create({
      data: {
        senderId,
        recipientId,
        mode: dto.mode,
        timeMs: dto.timeMs,
        incrementMs: dto.incrementMs ?? 0,
        senderColor: dto.senderColor ?? 'random',
        message: dto.message,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    await this.notifyGameInvitation(recipientId, invitation.id);
    return invitation;
  }

  async acceptGameInvitation(userId: string, invitationId: string) {
    const invitation = await this.prisma.gameInvitation.findUnique({ where: { id: invitationId } });
    if (!invitation || invitation.recipientId !== userId || invitation.status !== 'PENDING') {
      throw new NotFoundException('Convite pendente não encontrado');
    }
    if (invitation.expiresAt <= new Date()) {
      await this.expireInvitation(invitation.id);
      throw new BadRequestException('O convite expirou');
    }
    const recipientPrivacy = await this.prisma.userPrivacy.findUnique({
      where: { userId },
      select: { allowGameInvitations: true },
    });
    if (recipientPrivacy?.allowGameInvitations === false) {
      throw new ForbiddenException('Convites para partidas estão desativados');
    }

    const senderIsWhite = invitation.senderColor === 'random'
      ? randomInt(2) === 0
      : invitation.senderColor === 'white';
    const now = new Date();
    const game = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.gameInvitation.updateMany({
        where: { id: invitation.id, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'ACCEPTED' },
      });
      if (!claimed.count) throw new ConflictException('O convite já foi processado ou expirou');
      const createdGame = await tx.game.create({
        data: {
          mode: invitation.mode,
          status: 'ACTIVE',
          whiteId: senderIsWhite ? invitation.senderId : invitation.recipientId,
          blackId: senderIsWhite ? invitation.recipientId : invitation.senderId,
          whiteTimeMs: invitation.timeMs,
          blackTimeMs: invitation.timeMs,
          incrementMs: invitation.incrementMs,
          isPrivate: true,
          rated: false,
          startedAt: now,
          lastMoveAt: now,
        },
      });
      await tx.gameInvitation.update({
        where: { id: invitation.id },
        data: { gameId: createdGame.id },
      });
      return createdGame;
    });
    await this.notifyGameInvitationResult(invitation.senderId, invitation.id, 'GAME_INVITATION_ACCEPTED');
    return game;
  }

  async declineGameInvitation(userId: string, invitationId: string) {
    const pending = await this.prisma.gameInvitation.findUnique({ where: { id: invitationId } });
    if (!pending || pending.recipientId !== userId || pending.status !== 'PENDING') {
      throw new NotFoundException('Convite pendente não encontrado');
    }
    const invitation = await this.prisma.gameInvitation.updateMany({
      where: { id: invitationId, recipientId: userId, status: 'PENDING' },
      data: { status: 'DECLINED' },
    });
    if (!invitation.count) throw new NotFoundException('Convite pendente não encontrado');
    await this.notifyGameInvitationResult(pending.senderId, invitationId, 'GAME_INVITATION_DECLINED');
    return { declined: true };
  }

  async cancelGameInvitation(userId: string, invitationId: string) {
    const invitation = await this.prisma.gameInvitation.updateMany({
      where: { id: invitationId, senderId: userId, status: 'PENDING' },
      data: { status: 'CANCELED' },
    });
    if (!invitation.count) throw new NotFoundException('Convite pendente não encontrado');
    return { canceled: true };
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

  private async expireInvitations(userId: string) {
    const expired = await this.prisma.gameInvitation.updateMany({
      where: {
        status: 'PENDING',
        expiresAt: { lte: new Date() },
        OR: [{ senderId: userId }, { recipientId: userId }],
      },
      data: { status: 'EXPIRED' },
    });
    return expired.count;
  }

  private async expireInvitation(invitationId: string) {
    await this.prisma.gameInvitation.updateMany({
      where: { id: invitationId, status: 'PENDING', expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }

  private async notifyGameInvitation(recipientId: string, invitationId: string) {
    const settings = await this.prisma.userNotificationPreference.findUnique({
      where: { userId: recipientId },
      select: { inApp: true, gameInvitations: true },
    });
    if (settings?.inApp === false || settings?.gameInvitations === false) return;
    await this.prisma.notification.create({
      data: {
        recipientId,
        type: 'GAME_INVITATION',
        title: 'Convite para partida',
        body: 'Você recebeu um convite para uma partida privada.',
        resourceId: invitationId,
      },
    });
  }

  private async notifyGameInvitationResult(
    recipientId: string,
    invitationId: string,
    type: 'GAME_INVITATION_ACCEPTED' | 'GAME_INVITATION_DECLINED',
  ) {
    const settings = await this.prisma.userNotificationPreference.findUnique({
      where: { userId: recipientId },
      select: { inApp: true, gameInvitations: true },
    });
    if (settings?.inApp === false || settings?.gameInvitations === false) return;
    await this.prisma.notification.create({
      data: {
        recipientId,
        type,
        title: type === 'GAME_INVITATION_ACCEPTED' ? 'Convite aceito' : 'Convite recusado',
        body: type === 'GAME_INVITATION_ACCEPTED'
          ? 'Seu convite foi aceito. A partida já pode começar.'
          : 'Seu convite para partida foi recusado.',
        resourceId: invitationId,
      },
    });
  }
}
