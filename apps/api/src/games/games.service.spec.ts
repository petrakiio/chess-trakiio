import { Chess } from 'chess.js';
import { PrismaService } from '../prisma/prisma.service';
import { StockfishService } from '../stockfish/stockfish.service';
import { GamesService } from './games.service';

describe('Chess rules', () => {
  it('validates a legal opening and rejects an illegal move', () => {
    const chess = new Chess();
    expect(chess.move({ from: 'e2', to: 'e4' }).san).toBe('e4');
    expect(() => chess.move({ from: 'e4', to: 'e5' })).toThrow();
  });

  describe('GamesService untimed matches', () => {
    it('accepts legal moves without a clock even when the stored clock values are zero', async () => {
      const game = {
        id: 'untimed-game',
        mode: 'UNTIMED',
        status: 'ACTIVE',
        fen: new Chess().fen(),
        pgn: '',
        whiteId: 'player',
        blackId: 'opponent',
        engineThinking: false,
        positionVersion: 0,
        whiteTimeMs: 0,
        blackTimeMs: 0,
        incrementMs: 0,
        lastMoveAt: new Date(Date.now() - 60 * 60 * 1000),
        moves: [],
      };
      const expectedBoard = new Chess();
      expectedBoard.move('e4');
      const updated = {
        id: game.id,
        fen: expectedBoard.fen(),
        pgn: '1. e4',
        status: 'ACTIVE',
        result: null,
        whiteTimeMs: 0,
        blackTimeMs: 0,
      };
      const tx = {
        gameMove: { create: jest.fn().mockResolvedValue({}) },
        game: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...updated, engineThinking: false, engineError: null, positionVersion: 1 }),
        },
      };
      const prisma = {
        game: { findUnique: jest.fn().mockResolvedValue(game) },
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<typeof updated>) => callback(tx)),
      } as unknown as PrismaService;
      const service = new GamesService(prisma, {} as StockfishService);

      await expect(service.move(game.id, 'player', { from: 'e2', to: 'e4' }))
        .resolves.toMatchObject({ status: 'ACTIVE', fen: updated.fen, whiteTimeMs: 0 });
    });
  });

  it('detects checkmate', () => {
    const chess = new Chess();
    chess.move('f3');
    chess.move('e5');
    chess.move('g4');
    chess.move('d8h4');
    expect(chess.isCheckmate()).toBe(true);
  });

  it('returns a legal move from the bundled Stockfish engine', async () => {
    const engine = new StockfishService();
    const chess = new Chess();
    const result = await engine.analyze(chess.fen(), 1200, 5, { moveTimeMs: 200 });
    expect(result.bestMove).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
    expect(() => chess.move({
      from: result.bestMove.slice(0, 2),
      to: result.bestMove.slice(2, 4),
      promotion: result.bestMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
    })).not.toThrow();
  });
});
