import { Chess } from 'chess.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { StockfishService } from '../stockfish/stockfish.service';
import { CreateGameDto } from './dtos';
import { GamesService } from './games.service';

describe('Trainer game configuration and feedback', () => {
  it('accepts a trainer game with no clock and independent player/engine ratings', async () => {
    const dto = plainToInstance(CreateGameDto, {
      mode: 'AI',
      timeMs: 0,
      difficulty: 900,
      trainerMode: true,
      trainerPlayerRating: 1800,
      trainerDetail: 'DETAILED',
      trainerHintFrequency: 'RARE',
      trainerShowEvaluation: false,
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('persists trainer settings and uses the platform rating when the player omits one', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'trainer-game' });
    const profileLookup = jest.fn().mockResolvedValue({ aiRating: 1475 });
    const prisma = {
      playerProfile: { findUnique: profileLookup },
      game: { create },
    } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);

    await service.create('player', {
      mode: 'AI',
      timeMs: 0,
      difficulty: 850,
      trainerMode: true,
      trainerDetail: 'BRIEF',
      trainerHintFrequency: 'FREQUENT',
      trainerShowEvaluation: false,
    });

    expect(profileLookup).toHaveBeenCalledWith({
      where: { userId: 'player' },
      select: { aiRating: true },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        difficulty: 850,
        trainerMode: true,
        trainerPlayerRating: 1475,
        trainerDetail: 'BRIEF',
        trainerHintFrequency: 'FREQUENT',
        trainerShowEvaluation: false,
        whiteTimeMs: 0,
        blackTimeMs: 0,
      }),
    });
  });

  it('rejects low Stockfish ratings for trainer games', async () => {
    const service = new GamesService({} as PrismaService, {} as StockfishService);

    await expect(service.create('player', {
      mode: 'AI',
      timeMs: 300000,
      difficulty: 299,
      trainerMode: true,
    })).rejects.toThrow('rating do Stockfish no modo Treinador');
  });

  it('aggregates persistent trainer categories and mistake counts', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { category: 'check', classification: 'mistake', _count: { _all: 2 } },
      { category: 'check', classification: 'best', _count: { _all: 3 } },
      { category: 'capture', classification: 'blunder', _count: { _all: 1 } },
    ]);
    const prisma = { gameTrainerAnalysis: { groupBy } } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);

    await expect(service.trainerProgress('player')).resolves.toEqual([
      { category: 'check', total: 5, mistakes: 2, results: { mistake: 2, best: 3 } },
      { category: 'capture', total: 1, mistakes: 1, results: { blunder: 1 } },
    ]);
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({
      by: ['category', 'classification'],
      where: { userId: 'player', status: 'COMPLETED', playerMove: true },
    }));
  });

  it('analyzes moves sequentially and records a position-based explanation', async () => {
    const before = new Chess();
    const fenBefore = before.fen();
    const played = before.move('e4');
    const fenAfter = before.fen();
    const game = {
      id: 'trainer-game',
      trainerMode: true,
      trainerDetail: 'DETAILED',
      trainerShowEvaluation: false,
      whiteId: 'player',
      blackId: null,
      moves: [{ gameId: 'trainer-game', ply: 1, san: 'e4', fenBefore, fenAfter }],
    };
    const persisted: { analysisJson?: string; status?: string } = {};
    let activeAnalyses = 0;
    let maximumConcurrentAnalyses = 0;
    const analyze = jest.fn(async (fen: string) => {
      activeAnalyses += 1;
      maximumConcurrentAnalyses = Math.max(maximumConcurrentAnalyses, activeAnalyses);
      await new Promise<void>((resolve) => setImmediate(resolve));
      activeAnalyses -= 1;
      return fen === fenBefore
        ? { bestMove: 'e2e4', evaluationCp: 24, mateIn: null, principalVariation: ['e2e4', 'e7e5'], candidates: [] }
        : { bestMove: 'e7e5', evaluationCp: -12, mateIn: null, principalVariation: ['e7e5', 'g1f3'], candidates: [] };
    });
    const prisma = {
      game: { findUnique: jest.fn().mockResolvedValue(game) },
      gameTrainerAnalysis: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn(async ({ data }: { data: { analysisJson?: string; status?: string } }) => {
          Object.assign(persisted, data);
          return {};
        }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      gameMove: { findUnique: jest.fn().mockResolvedValue({ fenBefore, fenAfter }) },
    } as unknown as PrismaService;
    const service = new GamesService(prisma, { analyze } as unknown as StockfishService);
    const generate = Reflect.get(service, 'generateTrainerAnalysis') as (id: string, userId: string) => Promise<void>;

    await generate.call(service, 'trainer-game', 'player');

    expect(maximumConcurrentAnalyses).toBe(1);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(played.san).toBe('e4');
    expect(persisted.status).toBe('COMPLETED');
    expect(JSON.parse(persisted.analysisJson ?? '{}')).toMatchObject({
      classification: 'best',
      playerMove: true,
      bestSan: 'e4',
      threatSan: 'e5',
      showEvaluation: false,
    });
  });

  it('returns progressive hints without revealing hidden evaluations', async () => {
    const analysis = {
      classification: 'mistake',
      category: 'capture',
      moveSan: 'Nf3',
      bestSan: 'd4',
      threatSan: 'Qh4+',
      evaluationCp: -135,
      lossCp: 145,
      hint1: 'Observe suas peças.',
      hint2: 'A resposta começa com Qh4+.',
      explanation: 'A linha calculada começa com Qh4+ e dá xeque.',
      playerMove: true,
      showEvaluation: false,
    };
    const prisma = {
      game: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'trainer-game',
          trainerMode: true,
          trainerHintFrequency: 'OCCASIONAL',
          whiteId: 'player',
          blackId: null,
        }),
      },
      gameTrainerAnalysis: {
        findMany: jest.fn().mockResolvedValue([{
          ply: 4,
          status: 'COMPLETED',
          analysisJson: JSON.stringify(analysis),
        }]),
      },
    } as unknown as PrismaService;
    const service = new GamesService(prisma, {} as StockfishService);

    const first = await service.trainerAnalysis('trainer-game', 'player', 0);
    const solution = await service.trainerAnalysis('trainer-game', 'player', 3);

    expect(first.analysis).toMatchObject({ hint: 'Observe suas peças.', evaluationCp: null, hintLevel: 0, ply: 4 });
    expect(solution.analysis).toMatchObject({
      hint: analysis.explanation,
      evaluationCp: null,
      hintLevel: 3,
    });
  });
});
