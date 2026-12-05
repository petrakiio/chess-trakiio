import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({ cors: { origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173' } })
export class GamesGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('game.join')
  join(@ConnectedSocket() socket: Socket, @MessageBody() payload: { gameId: string }) {
    socket.join(`game:${payload.gameId}`);
    socket.emit('game.joined', { gameId: payload.gameId });
  }

  @SubscribeMessage('chat.send')
  chat(@ConnectedSocket() socket: Socket, @MessageBody() payload: { gameId: string; text: string }) {
    const text = payload.text.slice(0, 500);
    this.server.to(`game:${payload.gameId}`).emit('chat.message', { text });
  }
}
