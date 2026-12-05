import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Chess } from 'chess.js';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGameDto, MoveDto } from './dtos';

@Injectable()
export class GamesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateGameDto) {
    return this.prisma.game.create({
      data: {
        mode: dto.mode,
        status: dto.mode === 'AI' ? 'ACTIVE' : 'WAITING',
        whiteId: dto.side === 'black' ? null : userId,
        blackId: dto.side === 'black' ? userId : null,
        whiteTimeMs: dto.timeMs,
        blackTimeMs: dto.timeMs,
      },
    });
  }

  async findOne(gameId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game) throw new NotFoundException('Partida não encontrada');
    return game;
  }

  async move(gameId: string, userId: string, dto: MoveDto) {
    const game = await this.prisma.game.findUnique({ where: { id: gameId }, include: { moves: true } });
    if (!game) throw new NotFoundException('Partida não encontrada');
    if (game.status !== 'ACTIVE') throw new BadRequestException('A partida não está ativa');
    if (game.whiteId !== userId && game.blackId !== userId) throw new ForbiddenException();

    const chess = new Chess(game.fen);
    const expectedSide = chess.turn() === 'w' ? game.whiteId : game.blackId;
    if (expectedSide !== userId) throw new ForbiddenException('Não é sua vez');

    let move;
    try {
      move = chess.move({ from: dto.from, to: dto.to, promotion: dto.promotion });
    } catch {
      throw new BadRequestException('Movimento ilegal');
    }
    if (!move) throw new BadRequestException('Movimento ilegal');

    const status = chess.isCheckmate() || chess.isStalemate() || chess.isDraw() ? 'FINISHED' : 'ACTIVE';
    let result: string | null = null;
    if (chess.isCheckmate()) result = chess.turn() === 'w' ? '0-1' : '1-0';
    if (chess.isStalemate() || chess.isDraw()) result = '1/2-1/2';

    await this.prisma.$transaction([
      this.prisma.gameMove.create({
        data: {
          gameId,
          ply: game.moves.length + 1,
          san: move.san,
          fenBefore: game.fen,
          fenAfter: chess.fen(),
        },
      }),
      this.prisma.game.update({
        where: { id: gameId },
        data: { fen: chess.fen(), pgn: chess.pgn(), status, result },
      }),
    ]);

    return { gameId, san: move.san, fen: chess.fen(), status, result };
  }
}
