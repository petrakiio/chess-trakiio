import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import { GamesService } from './games.service';

@WebSocketGateway({ cors: { origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173' } })
export class GamesGateway {
  constructor(
    private readonly auth: AuthService,
    private readonly games: GamesService,
  ) {}

  @WebSocketServer()
  server!: Server;

  async handleConnection(socket: Socket) {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
      socket.disconnect(true);
      return;
    }
    try {
      const payload = await this.auth.verifyAccess(token);
      if (typeof payload.sub !== 'string') {
        socket.disconnect(true);
        return;
      }
      socket.data.userId = payload.sub;
    } catch {
      socket.disconnect(true);
    }
  }

  @SubscribeMessage('game.join')
  async join(@ConnectedSocket() socket: Socket, @MessageBody() payload: { gameId: string }) {
    const userId = socket.data.userId as string | undefined;
    if (!userId || typeof payload?.gameId !== 'string') {
      socket.emit('game.error', { message: 'Acesso inválido à partida' });
      return;
    }
    await this.games.findOne(payload.gameId, userId);
    socket.join(`game:${payload.gameId}`);
    socket.emit('game.joined', { gameId: payload.gameId });
  }

  @SubscribeMessage('chat.send')
  chat(@ConnectedSocket() socket: Socket, @MessageBody() payload: { gameId: string; text: string }) {
    if (!payload || typeof payload.gameId !== 'string' || typeof payload.text !== 'string'
      || !socket.rooms.has(`game:${payload.gameId}`)) {
      socket.emit('game.error', { message: 'Você não está nesta sala de partida' });
      return;
    }
    const text = payload.text.slice(0, 500);
    this.server.to(`game:${payload.gameId}`).emit('chat.message', { text });
  }
}
