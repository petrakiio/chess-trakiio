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
    expect(transaction.gameMove.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        gameId: 'ai-game',
        ply: 1,
        san: 'e4',
        whiteTimeBeforeMs: expect.any(Number),
        blackTimeBeforeMs: expect.any(Number),
      }),
    });
    expect(stockfish.analyze).toHaveBeenCalledWith(
      afterPlayerPosition,
      1500,
      expect.any(Number),
      expect.objectContaining({ moveTimeMs: expect.any(Number), signal: expect.any(AbortSignal) }),
    );
  });

  it('undoes only the player move while Stockfish is still thinking and restores its clock snapshot', async () => {
    const game = {
      ...activeGame(),
      fen: afterPlayerPosition,
      pgn: '1. e4',
      engineThinking: true,
      positionVersion: 1,
      moves: [{
        ply: 1, san: 'e4', fenBefore: startingPosition, fenAfter: afterPlayerPosition,
        whiteTimeBeforeMs: 285000, blackTimeBeforeMs: 300000,
      }],
    };
    const restoredGame = { ...activeGame(), positionVersion: 2, moves: [] };
    const transaction = {
      game: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(restoredGame),
      },
      gameMove: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      gameReview: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      gameTrainerAnalysis: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValue(game) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);
    const engineController = new AbortController();
    const engineJobs: Map<string, AbortController> = Reflect.get(service, 'engineJobs');
    engineJobs.set('ai-game', engineController);

    await expect(service.takeback('ai-game', 'player')).resolves.toBe(restoredGame);
    expect(engineController.signal.aborted).toBe(true);

    expect(transaction.game.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ engineThinking: true, positionVersion: 1 }),
      data: expect.objectContaining({
        fen: startingPosition,
        pgn: '',
        whiteTimeMs: 285000,
        blackTimeMs: 300000,
        engineThinking: false,
        engineError: null,
        positionVersion: { increment: 1 },
      }),
    }));
    expect(transaction.gameMove.deleteMany).toHaveBeenCalledWith({
      where: { gameId: 'ai-game', ply: { gte: 1 } },
    });
    expect(transaction.gameReview.deleteMany).toHaveBeenCalledWith({ where: { gameId: 'ai-game' } });
  });

  it('undoes a complete player-engine turn after the engine reply is persisted', async () => {
    const boardAfterE4 = new Chess();
    boardAfterE4.move('e4');
    const boardAfterE4E5 = new Chess(boardAfterE4.fen());
    boardAfterE4E5.move('e5');
    const boardAfterNf3 = new Chess(boardAfterE4E5.fen());
    boardAfterNf3.move('Nf3');
    const boardAfterNc6 = new Chess(boardAfterNf3.fen());
    boardAfterNc6.move('Nc6');
    const game = {
      ...activeGame(),
      fen: boardAfterNc6.fen(),
      pgn: '1. e4 e5 2. Nf3 Nc6',
      positionVersion: 4,
      whiteTimeMs: 275000,
      blackTimeMs: 295000,
      moves: [
        {
          ply: 1, san: 'e4', fenBefore: startingPosition, fenAfter: boardAfterE4.fen(),
          whiteTimeBeforeMs: 285000, blackTimeBeforeMs: 300000,
        },
        {
          ply: 2, san: 'e5', fenBefore: boardAfterE4.fen(), fenAfter: boardAfterE4E5.fen(),
          whiteTimeBeforeMs: 280000, blackTimeBeforeMs: 297000,
        },
        {
          ply: 3, san: 'Nf3', fenBefore: boardAfterE4E5.fen(), fenAfter: boardAfterNf3.fen(),
          whiteTimeBeforeMs: 278000, blackTimeBeforeMs: 295000,
        },
        {
          ply: 4, san: 'Nc6', fenBefore: boardAfterNf3.fen(), fenAfter: boardAfterNc6.fen(),
          whiteTimeBeforeMs: 277000, blackTimeBeforeMs: 293000,
        },
      ],
    };
    const restoredGame = { ...activeGame(), fen: boardAfterE4E5.fen(), pgn: '1. e4 e5', positionVersion: 5, moves: game.moves.slice(0, 2) };
    const transaction = {
      game: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(restoredGame),
      },
      gameMove: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
      gameReview: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      gameTrainerAnalysis: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValue(game) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);

    await service.takeback('ai-game', 'player');

    expect(transaction.game.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        fen: boardAfterE4E5.fen(),
        pgn: expect.stringContaining('1. e4 e5'),
        whiteTimeMs: 278000,
        blackTimeMs: 295000,
      }),
    }));
    expect(transaction.gameMove.deleteMany).toHaveBeenCalledWith({
      where: { gameId: 'ai-game', ply: { gte: 3 } },
    });
  });

  it('rejects takeback when the player has not made a move', async () => {
    const game = {
      ...activeGame(),
      whiteId: null,
      blackId: 'player',
      moves: [{ ply: 1, san: 'e4', fenBefore: startingPosition, fenAfter: afterPlayerPosition }],
    };
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValue(game) },
    } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);

    await expect(service.takeback('ai-game', 'player')).rejects.toThrow('Faça ao menos um lance');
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
