import { ConflictException } from '@nestjs/common';
import { Chess } from 'chess.js';
import { PrismaService } from '../prisma/prisma.service';
import { StockfishService } from '../stockfish/stockfish.service';
import { GamesService } from './games.service';

describe('GamesService asynchronous Stockfish turns', () => {
  const startingBoard = new Chess();
  const startingPosition = startingBoard.fen();
  const afterPlayerBoard = new Chess();
  afterPlayerBoard.move('e4');
  const afterPlayerPosition = afterPlayerBoard.fen();

  function activeGame() {
    return {
      id: 'ai-game',
      mode: 'AI',
      status: 'ACTIVE',
      fen: startingPosition,
      pgn: '',
      whiteId: 'player',
      blackId: null,
      whiteTimeMs: 300000,
      blackTimeMs: 300000,
      incrementMs: 0,
      difficulty: 1500,
      lastMoveAt: new Date(),
      engineThinking: false,
      engineError: null,
      positionVersion: 0,
      moves: [],
    };
  }

  it('persists and returns the player move while Stockfish searches asynchronously', async () => {
    const game = activeGame();
    const searching = {
      ...game,
      fen: afterPlayerPosition,
      pgn: '1. e4',
      engineThinking: true,
      positionVersion: 1,
      moves: [{ ply: 1, san: 'e4', fenBefore: startingPosition, fenAfter: afterPlayerPosition }],
    };
    const transaction = {
      game: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(searching),
      },
      gameMove: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValueOnce(game).mockResolvedValue(searching) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;
    const stockfish = {
      analyze: jest.fn(() => new Promise<never>(() => undefined)),
    } as unknown as StockfishService;
    const service = new GamesService(prisma, stockfish);

    const response = await service.move('ai-game', 'player', { from: 'e2', to: 'e4' });
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(response).toMatchObject({ fen: afterPlayerPosition, engineThinking: true, positionVersion: 1 });
    expect(transaction.gameMove.create).toHaveBeenCalledTimes(1);
    expect(stockfish.analyze).toHaveBeenCalledWith(
      afterPlayerPosition,
      1500,
      expect.any(Number),
      expect.objectContaining({ moveTimeMs: expect.any(Number), signal: expect.any(AbortSignal) }),
    );
  });

  it('rejects duplicate or stale moves before persisting them', async () => {
    const game = activeGame();
    const transaction = {
      game: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      gameMove: { create: jest.fn() },
    };
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValue(game) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;
    const stockfish = { analyze: jest.fn() } as unknown as StockfishService;
    const service = new GamesService(prisma, stockfish);

    await expect(service.move('ai-game', 'player', { from: 'e2', to: 'e4' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(transaction.gameMove.create).not.toHaveBeenCalled();
    expect(stockfish.analyze).not.toHaveBeenCalled();
  });
});
