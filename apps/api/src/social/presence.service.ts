import { Injectable } from '@nestjs/common';

@Injectable()
export class PresenceService {
  private readonly connections = new Map<string, number>();

  connect(userId: string) {
    this.connections.set(userId, (this.connections.get(userId) ?? 0) + 1);
  }

  disconnect(userId: string) {
    const remaining = (this.connections.get(userId) ?? 1) - 1;
    if (remaining > 0) this.connections.set(userId, remaining);
    else this.connections.delete(userId);
  }

  online(userId: string) {
    return this.connections.has(userId);
  }

  onlineUsers(userIds: string[]) {
    return new Set(userIds.filter((userId) => this.online(userId)));
  }
}
