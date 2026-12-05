import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Chess, Square } from 'chess.js';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { chooseEngineMove, planThinkingBudget, StockfishService } from '../stockfish/stockfish.service';
import { CreateGameDto, MoveDto } from './dtos';

interface ReviewMove {
  ply: number;
  san: string;
  playedUci: string;
  bestUci: string;
  bestSan: string;
  theme: string;
  evaluationBeforeCp: number;
  evaluationAfterCp: number;
  lossCp: number;
  classification: 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
  principalVariation: string[];
  fenBefore: string;
  explanation: string;
}

@Injectable()
export class GamesService implements OnModuleInit {
  private readonly logger = new Logger(GamesService.name);
  private readonly engineJobs = new Map<string, AbortController>();
  private readonly trainerJobs = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly stockfish: StockfishService,
  ) {}

  async onModuleInit() {
    const interrupted = await this.prisma.game.findMany({
      where: { mode: 'AI', status: 'ACTIVE', engineThinking: true },
      select: { id: true, whiteId: true, blackId: true, fen: true, positionVersion: true },
    });
    for (const game of interrupted) {
      const userId = game.whiteId ?? game.blackId;
      if (userId) this.scheduleEngineMove(game.id, userId, game.positionVersion, game.fen);
    }
  }

  async create(userId: string, dto: CreateGameDto & { difficulty?: number }) {
    if (dto.timeMs !== 0 && dto.timeMs < 60000) {
      throw new BadRequestException('Uma partida com relógio precisa ter ao menos um minuto');
    }
    if (dto.timeMs === 0 && !(dto.mode === 'AI' && dto.trainerMode)) {
      throw new BadRequestException('Partidas sem tempo estão disponíveis no modo Treinador');
    }
    if (dto.trainerMode && dto.mode !== 'AI') {
      throw new BadRequestException('O modo Treinador exige uma partida contra Stockfish');
    }
    if (dto.trainerMode && (dto.difficulty ?? 1200) < 300) {
      throw new BadRequestException('O rating do Stockfish no modo Treinador deve ser de 300 a 2800');
    }
    const now = new Date();
    const side = dto.side === 'random' ? (randomInt(2) === 0 ? 'white' : 'black') : dto.side ?? 'white';
    const isAiGame = dto.mode === 'AI';
    const profile = dto.trainerMode && dto.trainerPlayerRating === undefined
      ? await this.prisma.playerProfile.findUnique({ where: { userId }, select: { aiRating: true } })
      : null;
    const game = await this.prisma.game.create({
      data: {
        mode: dto.mode,
        status: isAiGame ? 'ACTIVE' : 'WAITING',
        whiteId: !isAiGame || side === 'white' ? userId : null,
        blackId: isAiGame && side === 'black' ? userId : null,
        whiteTimeMs: dto.timeMs,
        blackTimeMs: dto.timeMs,
        difficulty: Math.min(2800, Math.max(10, dto.difficulty ?? 1200)),
        trainerMode: dto.trainerMode ?? false,
        trainerPlayerRating: dto.trainerPlayerRating ?? profile?.aiRating ?? 1200,
        trainerDetail: dto.trainerDetail ?? 'STANDARD',
        trainerHintFrequency: dto.trainerHintFrequency ?? 'OCCASIONAL',
        trainerShowEvaluation: dto.trainerShowEvaluation ?? true,
        engineThinking: isAiGame && side === 'black',
        startedAt: isAiGame ? now : null,
        lastMoveAt: isAiGame ? now : null,
      },
    });
    if (isAiGame && side === 'black') {
      this.scheduleEngineMove(game.id, userId, game.positionVersion, game.fen);
    }
    return game;
  }

  async findOne(gameId: string, userId?: string) {
    let game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game) throw new NotFoundException('Partida não encontrada');
    if (userId && game.whiteId !== userId && game.blackId !== userId) {
      throw new ForbiddenException('Você não participa desta partida');
    }
    if (!this.isUntimed(game) && game.status === 'ACTIVE' && game.lastMoveAt) {
      const whiteToMove = new Chess(game.fen).turn() === 'w';
      const remaining = whiteToMove ? game.whiteTimeMs : game.blackTimeMs;
      if (remaining - (Date.now() - game.lastMoveAt.getTime()) <= 0) {
        const result = whiteToMove ? '0-1' : '1-0';
        const expired = await this.prisma.game.updateMany({
          where: {
            id: gameId,
            status: 'ACTIVE',
            positionVersion: game.positionVersion,
            fen: game.fen,
          },
          data: {
            status: 'FINISHED',
            result,
            engineThinking: false,
            engineError: null,
            positionVersion: { increment: 1 },
            whiteTimeMs: whiteToMove ? 0 : game.whiteTimeMs,
            blackTimeMs: whiteToMove ? game.blackTimeMs : 0,
          },
        });
        if (expired.count) {
          this.cancelEngineMove(gameId);
          if (userId && game.mode === 'AI') await this.updateAiRating(game, userId, result);
          if (userId) this.scheduleReview(gameId, userId);
        }
        game = await this.prisma.game.findUnique({
          where: { id: gameId },
          include: { moves: { orderBy: { ply: 'asc' } } },
        });
        if (!game) throw new NotFoundException('Partida não encontrada');
      }
    }
    return game;
  }

  async listForUser(userId: string) {
    const games = await this.prisma.game.findMany({
      where: { OR: [{ whiteId: userId }, { blackId: userId }] },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      include: { moves: { orderBy: { ply: 'desc' }, take: 1 } },
    });
    return games.map((game) => ({
      id: game.id,
      mode: game.mode,
      status: game.status,
      result: game.result,
      updatedAt: game.updatedAt,
      moves: game.moves.length,
    }));
  }

  async trainerAnalysis(gameId: string, userId: string, level: number) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      select: { id: true, trainerMode: true, trainerHintFrequency: true, whiteId: true, blackId: true },
    });
    if (!game) throw new NotFoundException('Partida não encontrada');
    if (game.whiteId !== userId && game.blackId !== userId) throw new ForbiddenException();
    if (!game.trainerMode) throw new BadRequestException('Esta partida não está no modo Treinador');
    const analyses = await this.prisma.gameTrainerAnalysis.findMany({
      where: { gameId },
      orderBy: { ply: 'desc' },
      take: 2,
    });
    const analysis = analyses[0];
    if (!analysis) return { status: 'ANALYZING', analysis: null };
    if (analysis.status !== 'COMPLETED') return { status: analysis.status, analysis: null };

    const visibleAnalysis = (row: typeof analysis) => {
      if (row.status !== 'COMPLETED') return null;
      const item = JSON.parse(row.analysisJson) as {
      classification: string;
      category: string;
      moveSan: string;
      bestSan: string;
      threatSan: string;
      evaluationCp: number;
      lossCp: number;
      hint1: string;
      hint2: string;
      explanation: string;
      playerMove: boolean;
      showEvaluation: boolean;
      };
      const { hint1, hint2, explanation, showEvaluation, ...visible } = item;
      return {
        ...visible,
        ply: row.ply,
        evaluationCp: showEvaluation ? visible.evaluationCp : null,
        hint: level >= 3 ? explanation
          : level >= 2 ? hint2
            : level === 1 ? hint1
              : game.trainerHintFrequency === 'RARE'
                ? 'A análise está pronta. Solicite uma dica quando quiser.'
                : game.trainerHintFrequency === 'FREQUENT' ? hint2 : hint1,
        hintLevel: Math.min(3, Math.max(0, level)),
      };
    };
    return {
      status: 'COMPLETED',
      analysis: visibleAnalysis(analysis),
      playerMove: analyses.find((row) => {
        if (row.status !== 'COMPLETED') return false;
        return (JSON.parse(row.analysisJson) as { playerMove: boolean }).playerMove;
      })
        ? visibleAnalysis(analyses.find((row) => row.status === 'COMPLETED'
          && (JSON.parse(row.analysisJson) as { playerMove: boolean }).playerMove)!)
        : null,
    };
  }

  async trainerProgress(userId: string) {
    const groups = await this.prisma.gameTrainerAnalysis.groupBy({
      by: ['category', 'classification'],
      where: { userId, status: 'COMPLETED', playerMove: true },
      _count: { _all: true },
    });
    const categories = new Map<string, { total: number; mistakes: number; results: Record<string, number> }>();
    for (const group of groups) {
      const progress = categories.get(group.category) ?? { total: 0, mistakes: 0, results: {} };
      const count = group._count._all;
      progress.total += count;
      progress.results[group.classification] = count;
      if (['inaccuracy', 'mistake', 'blunder'].includes(group.classification)) progress.mistakes += count;
      categories.set(group.category, progress);
    }
    return [...categories.entries()].map(([category, progress]) => ({ category, ...progress }));
  }

  async joinMatchmaking(userId: string) {
    while (true) {
      const waiting = await this.prisma.game.findFirst({
        where: {
          mode: 'RAPID',
          status: 'WAITING',
          whiteId: { not: userId },
          blackId: null,
        },
        orderBy: { createdAt: 'asc' },
      });
      if (!waiting) break;
      const now = new Date();
      const joined = await this.prisma.game.updateMany({
        where: { id: waiting.id, status: 'WAITING', blackId: null, whiteId: { not: userId } },
        data: { blackId: userId, status: 'ACTIVE', startedAt: now, lastMoveAt: now },
      });
      if (joined.count) return this.findOne(waiting.id, userId);
    }

    return this.prisma.game.create({
      data: {
        mode: 'RAPID',
        status: 'WAITING',
        whiteId: userId,
        whiteTimeMs: 600000,
        blackTimeMs: 600000,
      },
    });
  }

  async move(gameId: string, userId: string, dto: MoveDto) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game) throw new NotFoundException('Partida não encontrada');
    if (game.status !== 'ACTIVE') throw new BadRequestException('A partida não está ativa');
    if (game.whiteId !== userId && game.blackId !== userId) throw new ForbiddenException();
    if (game.engineThinking) throw new ConflictException('Stockfish está pensando na resposta.');

    const chess = new Chess(game.fen);
    const isWhite = chess.turn() === 'w';
    const isUsersTurn = (isWhite ? game.whiteId : game.blackId) === userId;
    if (!isUsersTurn) throw new ForbiddenException('Não é sua vez');

    const now = new Date();
    const untimed = this.isUntimed(game);
    const elapsed = untimed
      ? 0
      : Math.max(0, now.getTime() - (game.lastMoveAt?.getTime() ?? now.getTime()));
    let whiteTimeMs = game.whiteTimeMs - (isWhite ? elapsed : 0);
    let blackTimeMs = game.blackTimeMs - (isWhite ? 0 : elapsed);
    if (!untimed && (whiteTimeMs <= 0 || blackTimeMs <= 0)) {
      const winner = whiteTimeMs <= 0 ? '0-1' : '1-0';
      const finished = await this.prisma.game.update({
        where: { id: gameId },
        data: {
          status: 'FINISHED',
          result: winner,
          whiteTimeMs: Math.max(0, whiteTimeMs),
          blackTimeMs: Math.max(0, blackTimeMs),
        },
      });
      if (game.mode === 'AI') await this.updateAiRating(game, userId, winner);
      this.scheduleReview(finished.id, userId);
      throw new BadRequestException('Seu tempo acabou');
    }

    const whiteTimeBeforeMs = Math.max(0, whiteTimeMs);
    const blackTimeBeforeMs = Math.max(0, blackTimeMs);
    const fenBefore = chess.fen();
    const played = this.makeMove(chess, dto);
    if (isWhite) whiteTimeMs += game.incrementMs;
    else blackTimeMs += game.incrementMs;
    const result = this.resultFor(chess);
    const nextVersion = game.positionVersion + 1;
    const engineThinking = game.mode === 'AI' && !result;
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.game.updateMany({
        where: {
          id: gameId,
          status: 'ACTIVE',
          engineThinking: false,
          positionVersion: game.positionVersion,
          fen: game.fen,
        },
        data: {
          fen: chess.fen(),
          pgn: chess.pgn(),
          status: result ? 'FINISHED' : 'ACTIVE',
          result,
          whiteTimeMs: Math.max(0, whiteTimeMs),
          blackTimeMs: Math.max(0, blackTimeMs),
          lastMoveAt: now,
          engineThinking,
          engineError: null,
          positionVersion: { increment: 1 },
        },
      });
      if (!claimed.count) throw new ConflictException('A posição mudou. Atualize a partida e tente novamente.');
      await tx.gameMove.create({
        data: {
          gameId,
          ply: game.moves.length + 1,
          san: played.san,
          fenBefore,
          fenAfter: chess.fen(),
          whiteTimeBeforeMs,
          blackTimeBeforeMs,
        },
      });
      return tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { moves: { orderBy: { ply: 'asc' } } },
      });
    });

    if (result) {
      if (game.mode === 'AI') await this.updateAiRating(game, userId, result);
      if (game.trainerMode) {
        void this.scheduleTrainerAnalysis(gameId, userId).finally(() => this.scheduleReview(gameId, userId));
      } else {
        this.scheduleReview(gameId, userId);
      }
    } else if (engineThinking) {
      this.scheduleEngineMove(gameId, userId, updated.positionVersion, updated.fen);
    }
    return {
      gameId,
      moves: [{ san: played.san, fen: chess.fen() }],
      fen: updated.fen,
      status: updated.status,
      result: updated.result,
      whiteTimeMs: updated.whiteTimeMs,
      blackTimeMs: updated.blackTimeMs,
      engineThinking: updated.engineThinking,
      engineError: updated.engineError,
      positionVersion: updated.positionVersion,
    };
  }

  async retryEngineMove(gameId: string, userId: string) {
    const game = await this.findOne(gameId, userId);
    if (game.mode !== 'AI') throw new BadRequestException('Esta partida não usa Stockfish');
    if (!game.engineError || game.engineThinking || game.status !== 'ACTIVE') {
      throw new ConflictException('Não há uma resposta do motor para tentar novamente');
    }
    const engineIsWhite = new Chess(game.fen).turn() === 'w';
    const enginePlayerId = engineIsWhite ? game.whiteId : game.blackId;
    if (enginePlayerId === userId) throw new ConflictException('É a sua vez de jogar');
    const claimed = await this.prisma.game.updateMany({
      where: {
        id: gameId,
        status: 'ACTIVE',
        engineThinking: false,
        engineError: { not: null },
        positionVersion: game.positionVersion,
      },
      data: { engineThinking: true, engineError: null },
    });
    if (!claimed.count) throw new ConflictException('A posição mudou. Atualize e tente novamente.');
    this.scheduleEngineMove(gameId, userId, game.positionVersion, game.fen);
    return { engineThinking: true };
  }

  async takeback(gameId: string, userId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game) throw new NotFoundException('Partida não encontrada');
    if (game.mode !== 'AI') throw new BadRequestException('Voltar lances está disponível contra o Stockfish');
    if (game.status !== 'ACTIVE') throw new BadRequestException('A partida não está ativa');
    if (game.whiteId !== userId && game.blackId !== userId) throw new ForbiddenException();

    const playerColor = game.whiteId === userId ? 'w' : 'b';
    const lastMove = game.moves.at(-1);
    if (!lastMove) throw new BadRequestException('Ainda não há lances para voltar');

    const moveColor = (ply: number) => ply % 2 === 1 ? 'w' : 'b';
    const firstMoveToUndo = moveColor(lastMove.ply) === playerColor
      ? lastMove
      : game.moves.at(-2);
    if (!firstMoveToUndo || moveColor(firstMoveToUndo.ply) !== playerColor) {
      throw new BadRequestException('Faça ao menos um lance antes de solicitar a volta');
    }
    const whiteTimeBeforeMs = firstMoveToUndo.whiteTimeBeforeMs;
    const blackTimeBeforeMs = firstMoveToUndo.blackTimeBeforeMs;
    if (whiteTimeBeforeMs === null || whiteTimeBeforeMs === undefined
      || blackTimeBeforeMs === null || blackTimeBeforeMs === undefined) {
      throw new BadRequestException('Este lance não possui snapshot de relógio e não pode ser desfeito');
    }

    const remainingMoves = game.moves.filter((move) => move.ply < firstMoveToUndo.ply);
    const restoredBoard = new Chess();
    try {
      for (const move of remainingMoves) restoredBoard.move(move.san);
    } catch {
      throw new ConflictException('O histórico da partida está inconsistente e não pode ser restaurado');
    }
    if (restoredBoard.fen() !== firstMoveToUndo.fenBefore) {
      throw new ConflictException('O histórico da partida não corresponde à posição anterior');
    }

    const restored = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.game.updateMany({
        where: {
          id: gameId,
          status: 'ACTIVE',
          positionVersion: game.positionVersion,
          fen: game.fen,
          engineThinking: game.engineThinking,
        },
        data: {
          fen: firstMoveToUndo.fenBefore,
          pgn: remainingMoves.length ? restoredBoard.pgn() : '',
          result: null,
          whiteTimeMs: whiteTimeBeforeMs,
          blackTimeMs: blackTimeBeforeMs,
          lastMoveAt: new Date(),
          engineThinking: false,
          engineError: null,
          positionVersion: { increment: 1 },
        },
      });
      if (!updated.count) throw new ConflictException('A posição mudou. Atualize e tente novamente.');
      await tx.gameMove.deleteMany({
        where: { gameId, ply: { gte: firstMoveToUndo.ply } },
      });
      await tx.gameReview.deleteMany({ where: { gameId } });
      await tx.gameTrainerAnalysis.deleteMany({
        where: { gameId, ply: { gte: firstMoveToUndo.ply } },
      });
      return tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { moves: { orderBy: { ply: 'asc' } } },
      });
    });

    this.cancelEngineMove(gameId);
    return restored;
  }

  async resign(gameId: string, userId: string) {
    const game = await this.findOne(gameId, userId);
    if (game.status !== 'ACTIVE') throw new BadRequestException('A partida não está ativa');
    const result = game.whiteId === userId ? '0-1' : '1-0';
    const resigned = await this.prisma.game.updateMany({
      where: { id: gameId, status: 'ACTIVE', positionVersion: game.positionVersion },
      data: {
        status: 'ABANDONED',
        result,
        engineThinking: false,
        engineError: null,
        positionVersion: { increment: 1 },
      },
    });
    if (!resigned.count) throw new ConflictException('A partida mudou. Atualize e tente novamente.');
    this.cancelEngineMove(gameId);
    if (game.mode === 'AI') await this.updateAiRating(game, userId, result);
    this.scheduleReview(gameId, userId);
    return { status: 'ABANDONED', result };
  }


  async review(gameId: string, userId: string) {
    const game = await this.findOne(gameId, userId);
    if (game.status === 'ACTIVE' || game.status === 'WAITING') {
      throw new BadRequestException('A revisão fica disponível após o término da partida');
    }
    const stored = await this.prisma.gameReview.findUnique({ where: { gameId } });
    if (stored?.status === 'COMPLETED') return JSON.parse(stored.analysisJson);
    if (stored?.status === 'PENDING') return { status: 'PENDING' };
    await this.generateReview(gameId, userId);
    const result = await this.prisma.gameReview.findUnique({ where: { gameId } });
    return result?.status === 'COMPLETED'
      ? JSON.parse(result.analysisJson)
      : { status: result?.status ?? 'PENDING' };
  }

  async dashboard(userId: string) {
    const [user, games, attempts, reviews, ratingHistory] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { username: true, profile: true },
      }),
      this.prisma.game.findMany({
        where: { OR: [{ whiteId: userId }, { blackId: userId }] },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      }),
      this.prisma.trainingAttempt.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.gameReview.findMany({ where: { userId, status: 'COMPLETED' }, orderBy: { createdAt: 'desc' } }),
      this.prisma.ratingHistory.findMany({ where: { userId, mode: 'AI' }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    if (!user) throw new NotFoundException('Usuário não encontrado');
    const completed = games.filter((game) => game.status === 'FINISHED' || game.status === 'ABANDONED');
    const wins = completed.filter((game) =>
      game.result === (game.whiteId === userId ? '1-0' : '0-1'),
    ).length;
    const draws = completed.filter((game) => game.result === '1/2-1/2').length;
    const reviewMoves = reviews.flatMap((review) => {
      try { return JSON.parse(review.analysisJson) as ReviewMove[]; } catch { return []; }
    });
    const missed = reviewMoves.filter((move) => move.classification === 'mistake' || move.classification === 'blunder');
    const themes = missed.reduce<Record<string, number>>((result, move) => {
      result[move.theme] = (result[move.theme] ?? 0) + 1;
      return result;
    }, {});
    const trainingByCategory = attempts.reduce<Record<string, { correct: number; total: number }>>((result, attempt) => {
      const item = result[attempt.category] ?? { correct: 0, total: 0 };
      item.total += 1;
      if (attempt.correct) item.correct += 1;
      result[attempt.category] = item;
      return result;
    }, {});
    return {
      username: user.username,
      profile: user.profile,
      games: games.map((game) => ({
        id: game.id, mode: game.mode, status: game.status, result: game.result,
        updatedAt: game.updatedAt, moves: game.pgn.split(/\s+/).filter(Boolean).length,
      })),
      ratingHistory: ratingHistory.reverse(),
      stats: {
        played: completed.length,
        wins,
        losses: completed.length - wins - draws,
        draws,
        reviews: reviews.length,
        trainingAttempts: attempts.length,
      },
      diagnosis: {
        reviewedMoves: reviewMoves.length,
        mistakes: missed.length,
        frequentIssues: Object.entries(themes)
          .filter(([, count]) => count >= 2)
          .map(([category, count]) => ({
            category,
            count,
            suggestion: category === 'xeque-mate'
              ? 'Pratique a busca por mates e respostas contra ameaças de mate.'
              : category === 'xeque'
                ? 'Verifique xeques candidatos antes de escolher um lance.'
                : category === 'captura-tática'
                  ? 'Revise peças atacadas e capturas forçantes antes de mover.'
                  : 'Compare candidatas e avalie as ameaças do adversário antes de jogar.',
          })),
      },
      trainingByCategory,
    };
  }

  async trainingExercise(userId: string) {
    const [reviews, solved] = await Promise.all([
      this.prisma.gameReview.findMany({
      where: { userId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      }),
      this.prisma.trainingAttempt.findMany({
        where: { userId, correct: true, sourceGameId: { not: null }, sourcePly: { not: null } },
        select: { sourceGameId: true, sourcePly: true },
      }),
    ]);
    const solvedKeys = new Set(solved.map((item) => `${item.sourceGameId}:${item.sourcePly}`));
    for (const review of reviews) {
      const entries = JSON.parse(review.analysisJson) as ReviewMove[];
      const candidate = entries.find((entry) =>
        (entry.classification === 'mistake' || entry.classification === 'blunder' || entry.classification === 'inaccuracy')
          && !solvedKeys.has(`${review.gameId}:${entry.ply}`),
      );
      if (candidate) {
        const category = candidate.theme;
        return {
          sourceGameId: review.gameId,
          ply: candidate.ply,
          fen: candidate.fenBefore,
          category,
          objective: `Encontre o melhor lance. Tema: ${category}.`,
          hints: [
            'Observe primeiro os xeques, capturas e ameaças diretas.',
            'Procure uma jogada que crie uma ameaça difícil de responder.',
            `Tema do exercício: ${category}.`,
          ],
        };
      }
    }
    return null;
  }

  async answerTraining(userId: string, gameId: string, ply: number, moveUci: string, elapsedMs: number) {
    const review = await this.prisma.gameReview.findFirst({
      where: { gameId, userId, status: 'COMPLETED' },
    });
    if (!review) throw new NotFoundException('Exercício de revisão não encontrado');
    const exercise = (JSON.parse(review.analysisJson) as ReviewMove[]).find((move) => move.ply === ply);
    if (!exercise) throw new NotFoundException('Exercício não encontrado');

    let submitted = moveUci.toLowerCase();
    try {
      const board = new Chess(exercise.fenBefore);
      const result = board.move({
        from: submitted.slice(0, 2) as Square,
        to: submitted.slice(2, 4) as Square,
        promotion: submitted[4] as 'q' | 'r' | 'b' | 'n' | undefined,
      });
      submitted = result ? `${result.from}${result.to}${result.promotion ?? ''}` : '';
    } catch {
      submitted = '';
    }
    const correct = submitted === exercise.bestUci.toLowerCase();
    const category = exercise.theme;
    await this.prisma.trainingAttempt.create({
      data: {
        userId,
        category,
        correct,
        elapsedMs: Math.min(Math.max(0, elapsedMs), 3600000),
        sourceGameId: gameId,
        sourcePly: ply,
      },
    });
    return {
      correct,
      solution: exercise.bestSan,
      explanation: exercise.explanation,
    };
  }

  private makeMove(chess: Chess, dto: MoveDto) {
    try {
      const move = chess.move({ from: dto.from, to: dto.to, promotion: dto.promotion });
      if (move) return move;
    } catch {
      throw new BadRequestException('Movimento ilegal');
    }
    throw new BadRequestException('Movimento ilegal');
  }

  private resultFor(chess: Chess): string | null {
    if (chess.isCheckmate()) return chess.turn() === 'w' ? '0-1' : '1-0';
    if (chess.isStalemate() || chess.isDraw()) return '1/2-1/2';
    return null;
  }

  private isUntimed(game: { mode: string; whiteTimeMs: number; blackTimeMs: number }) {
    return game.mode === 'UNTIMED'
      || (game.mode === 'AI' && game.whiteTimeMs === 0 && game.blackTimeMs === 0);
  }

  private scheduleEngineMove(gameId: string, userId: string, positionVersion: number, fen: string) {
    if (this.engineJobs.has(gameId)) return;
    const controller = new AbortController();
    this.engineJobs.set(gameId, controller);
    void this.executeEngineMove(gameId, userId, positionVersion, fen, controller.signal)
      .catch(async (error: unknown) => {
        if (controller.signal.aborted) return;
        this.logger.error(
          `Falha na resposta Stockfish da partida ${gameId}`,
          error instanceof Error ? error.stack : String(error),
        );
        const failed = await this.prisma.game.updateMany({
          where: { id: gameId, status: 'ACTIVE', engineThinking: true, positionVersion, fen },
          data: {
            engineThinking: false,
            engineError: 'Não foi possível calcular a resposta. Tente novamente.',
            positionVersion: { increment: 1 },
          },
        });
        if (failed.count) {
          const current = await this.prisma.game.findUnique({
            where: { id: gameId },
            select: { trainerMode: true },
          });
          if (current?.trainerMode) this.scheduleTrainerAnalysis(gameId, userId);
        }
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Falha ao registrar erro do Stockfish da partida ${gameId}`,
          error instanceof Error ? error.stack : String(error),
        );
      })
      .finally(() => {
        if (this.engineJobs.get(gameId) === controller) this.engineJobs.delete(gameId);
      });
  }

  private async executeEngineMove(
    gameId: string,
    userId: string,
    positionVersion: number,
    expectedFen: string,
    signal: AbortSignal,
  ) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game || game.mode !== 'AI' || game.status !== 'ACTIVE' || !game.engineThinking
      || game.positionVersion !== positionVersion || game.fen !== expectedFen) return;

    const board = new Chess(game.fen);
    const engineIsWhite = board.turn() === 'w';
    const enginePlayerId = engineIsWhite ? game.whiteId : game.blackId;
    if (enginePlayerId === userId) return;

    const startedAt = Date.now();
    const untimed = this.isUntimed(game);
    const elapsedBeforeSearch = untimed ? 0
      : Math.max(0, startedAt - (game.lastMoveAt?.getTime() ?? startedAt));
    const engineClock = engineIsWhite ? game.whiteTimeMs : game.blackTimeMs;
    const remainingBeforeSearch = untimed ? Number.POSITIVE_INFINITY : engineClock - elapsedBeforeSearch;
    if (remainingBeforeSearch <= 0) {
      await this.finishEngineTimeout(game, userId, engineIsWhite);
      return;
    }

    const budget = planThinkingBudget(game.fen, game.difficulty, Math.random, remainingBeforeSearch);
    const engineResult = await this.stockfish.analyze(game.fen, game.difficulty, budget.depth, {
      moveTimeMs: budget.moveTimeMs,
      multiPv: budget.multiPv,
      signal,
    });
    if (signal.aborted) return;

    const fenBefore = board.fen();
    let move;
    try {
      const legalMoves = board.moves({ verbose: true }).map((candidate) =>
        `${candidate.from}${candidate.to}${candidate.promotion ?? ''}`,
      );
      const selectedMove = chooseEngineMove(engineResult, game.difficulty, legalMoves);
      move = board.move({
        from: selectedMove.slice(0, 2) as Square,
        to: selectedMove.slice(2, 4) as Square,
        promotion: selectedMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
      });
    } catch {
      throw new BadRequestException('Stockfish retornou um movimento inválido');
    }
    if (!move) throw new BadRequestException('Stockfish retornou um movimento inválido');

    const now = new Date();
    const elapsed = untimed ? 0
      : Math.max(0, now.getTime() - (game.lastMoveAt?.getTime() ?? now.getTime()));
    let whiteTimeMs = game.whiteTimeMs - (engineIsWhite ? elapsed : 0);
    let blackTimeMs = game.blackTimeMs - (engineIsWhite ? 0 : elapsed);
    const whiteTimeBeforeMs = Math.max(0, whiteTimeMs);
    const blackTimeBeforeMs = Math.max(0, blackTimeMs);
    if (engineIsWhite) whiteTimeMs += game.incrementMs;
    else blackTimeMs += game.incrementMs;
    if (!untimed && (whiteTimeMs <= 0 || blackTimeMs <= 0)) {
      await this.finishEngineTimeout(game, userId, engineIsWhite);
      return;
    }

    const result = this.resultFor(board);
    const committed = await this.prisma.$transaction(async (tx) => {
      const applied = await tx.game.updateMany({
        where: {
          id: game.id,
          status: 'ACTIVE',
          engineThinking: true,
          positionVersion: game.positionVersion,
          fen: game.fen,
        },
        data: {
          fen: board.fen(),
          pgn: board.pgn(),
          status: result ? 'FINISHED' : 'ACTIVE',
          result,
          engineThinking: false,
          engineError: null,
          positionVersion: { increment: 1 },
          whiteTimeMs: Math.max(0, whiteTimeMs),
          blackTimeMs: Math.max(0, blackTimeMs),
          lastMoveAt: now,
        },
      });
      if (!applied.count) return false;
      await tx.gameMove.create({
        data: {
          gameId,
          ply: game.moves.length + 1,
          san: move.san,
          fenBefore,
          fenAfter: board.fen(),
          whiteTimeBeforeMs,
          blackTimeBeforeMs,
        },
      });
      return true;
    });

    if (committed) {
      if (result) {
        await this.updateAiRating(game, userId, result);
        if (game.trainerMode) {
          void this.scheduleTrainerAnalysis(gameId, userId).finally(() => this.scheduleReview(gameId, userId));
          return;
        }
        this.scheduleReview(gameId, userId);
      }
      if (game.trainerMode) this.scheduleTrainerAnalysis(gameId, userId);
    }
  }

  private async finishEngineTimeout(
    game: { id: string; mode: string; difficulty: number; whiteId: string | null; fen: string; positionVersion: number; whiteTimeMs: number; blackTimeMs: number },
    userId: string,
    engineIsWhite: boolean,
  ) {
    const result = engineIsWhite ? '0-1' : '1-0';
    const expired = await this.prisma.game.updateMany({
      where: {
        id: game.id,
        status: 'ACTIVE',
        engineThinking: true,
        positionVersion: game.positionVersion,
        fen: game.fen,
      },
      data: {
        status: 'FINISHED',
        result,
        engineThinking: false,
        engineError: null,
        positionVersion: { increment: 1 },
        whiteTimeMs: engineIsWhite ? 0 : game.whiteTimeMs,
        blackTimeMs: engineIsWhite ? game.blackTimeMs : 0,
      },
    });
    if (!expired.count) return;
    if (game.mode === 'AI') await this.updateAiRating(game, userId, result);
    this.scheduleReview(game.id, userId);
  }

  private cancelEngineMove(gameId: string) {
    this.engineJobs.get(gameId)?.abort(new Error('Engine position became obsolete'));
  }

  private scheduleReview(gameId: string, userId: string) {
    void this.generateReview(gameId, userId).catch((error: unknown) => {
      this.logger.error(`Falha ao gerar revisão de ${gameId}`, error instanceof Error ? error.stack : String(error));
    });
  }

  private scheduleTrainerAnalysis(gameId: string, userId: string): Promise<void> {
    const existingJob = this.trainerJobs.get(gameId);
    if (existingJob) return existingJob.then(() => this.scheduleTrainerAnalysis(gameId, userId));
    const job = this.generateTrainerAnalysis(gameId, userId)
      .catch((error: unknown) => {
        this.logger.error(
          `Falha ao analisar a partida com o Treinador ${gameId}`,
          error instanceof Error ? error.stack : String(error),
        );
      })
      .finally(() => {
        if (this.trainerJobs.get(gameId) === job) this.trainerJobs.delete(gameId);
      });
    this.trainerJobs.set(gameId, job);
    return job;
  }

  private async generateTrainerAnalysis(gameId: string, userId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game?.trainerMode) return;

    for (const move of game.moves) {
      const saved = await this.prisma.gameTrainerAnalysis.findUnique({
        where: { gameId_ply: { gameId, ply: move.ply } },
        select: { id: true, status: true },
      });
      if (saved?.status === 'COMPLETED') continue;

      await this.prisma.gameTrainerAnalysis.upsert({
        where: { gameId_ply: { gameId, ply: move.ply } },
        create: {
          gameId, userId, ply: move.ply, status: 'PENDING', analysisJson: '{}',
          category: 'calculation', classification: 'pending', playerMove: false,
        },
        update: { status: 'PENDING' },
      });

      try {
        const before = await this.stockfish.analyze(
          move.fenBefore, 2800, 8, { moveTimeMs: 500, multiPv: 3 },
        );
        const after = await this.stockfish.analyze(
          move.fenAfter, 2800, 8, { moveTimeMs: 500, multiPv: 3 },
        );
        const beforeBoard = new Chess(move.fenBefore);
        const bestMove = beforeBoard.move({
          from: before.bestMove.slice(0, 2) as Square,
          to: before.bestMove.slice(2, 4) as Square,
          promotion: before.bestMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
        });
        const afterBoard = new Chess(move.fenAfter);
        const threatMove = afterBoard.move({
          from: after.bestMove.slice(0, 2) as Square,
          to: after.bestMove.slice(2, 4) as Square,
          promotion: after.bestMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
        });
        const moverColor = move.ply % 2 === 1 ? 'w' : 'b';
        const playerColor = game.whiteId === userId ? 'w' : 'b';
        const evaluationForPlayer = afterBoard.turn() === playerColor
          ? after.evaluationCp
          : -after.evaluationCp;
        const playerMove = moverColor === playerColor;
        const playedMove = new Chess(move.fenBefore).move(move.san);
        const playedUci = playedMove
          ? `${playedMove.from}${playedMove.to}${playedMove.promotion ?? ''}`
          : '';
        const bestSan = bestMove?.san ?? before.bestMove;
        const lossCp = Math.max(0, before.evaluationCp + after.evaluationCp);
        const alreadyLosing = before.evaluationCp <= -500 && -after.evaluationCp <= -500;
        const classification = !playerMove ? 'opponent'
          : afterBoard.isCheckmate() || afterBoard.isDraw() || playedUci === before.bestMove || lossCp < 20 ? 'best'
            : lossCp < 50 ? 'excellent'
              : lossCp < 100 ? 'good'
                : lossCp < 200 ? 'inaccuracy'
                  : alreadyLosing ? 'inaccuracy'
                    : lossCp < 400 ? 'mistake' : 'blunder';
        const category = threatMove?.san.includes('+') || threatMove?.san.includes('#')
          ? 'check'
          : threatMove?.captured ? 'capture'
            : 'calculation';
        const threatDescription = threatMove
          ? threatMove.san.includes('#')
            ? `A melhor continuação encontrada é ${threatMove.san}, com xeque-mate.`
            : threatMove.san.includes('+')
              ? `A melhor continuação encontrada é ${threatMove.san}, dando xeque.`
              : threatMove.captured
                ? `A melhor continuação encontrada é ${threatMove.san}, que captura uma peça.`
                : `A linha mais forte encontrada começa com ${threatMove.san}; examine as casas e peças afetadas.`
          : 'A análise não encontrou uma continuação legal para esta posição.';
        const pvBoard = new Chess(move.fenBefore);
        const pvSan = before.principalVariation.slice(0, 4).map((uci) => {
          const pvMove = pvBoard.move({
            from: uci.slice(0, 2) as Square,
            to: uci.slice(2, 4) as Square,
            promotion: uci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
          });
          return pvMove?.san ?? '';
        }).filter(Boolean).join(' ');
        const baseExplanation = playerMove
          ? `${move.san}: ${classification === 'best' || classification === 'excellent'
            ? 'o lance mantém uma boa avaliação.'
            : `o motor encontrou ${bestSan} como alternativa mais forte; perda estimada de ${Math.round(lossCp)} centipeões.`} ${threatDescription}`
          : `O adversário jogou ${move.san}. ${threatDescription}`;
        const explanation = game.trainerDetail === 'BRIEF'
          ? `${playerMove ? `Seu lance ${move.san}` : `O adversário jogou ${move.san}`}. Melhor continuação: ${bestSan}.`
          : game.trainerDetail === 'DETAILED'
            ? `${baseExplanation} A linha principal calculada começa: ${pvSan || bestSan}. ${game.trainerPlayerRating < 1000
              ? 'Dica de cálculo: confira primeiro xeques, capturas e ameaças diretas.'
              : game.trainerPlayerRating < 1600
                ? 'Compare as respostas forçadas e a segurança das peças antes de escolher.'
                : 'Compare a linha principal com alternativas e avalie as consequências posicionais.'}`
            : `${baseExplanation} ${game.trainerPlayerRating < 1000
              ? 'Confira xeques, capturas e ameaças diretas antes de responder.'
              : game.trainerPlayerRating < 1600
                ? 'Compare as respostas forçadas e a segurança das peças.'
                : 'Compare a linha principal com alternativas.'}`;
        const currentMove = await this.prisma.gameMove.findUnique({
          where: { gameId_ply: { gameId, ply: move.ply } },
          select: { fenBefore: true, fenAfter: true },
        });
        if (!currentMove || currentMove.fenBefore !== move.fenBefore || currentMove.fenAfter !== move.fenAfter) {
          await this.prisma.gameTrainerAnalysis.deleteMany({ where: { gameId, ply: move.ply } });
          continue;
        }
        await this.prisma.gameTrainerAnalysis.update({
          where: { gameId_ply: { gameId, ply: move.ply } },
          data: {
            status: 'COMPLETED',
            category: playerMove ? category : 'opponent',
            classification,
            playerMove,
            analysisJson: JSON.stringify({
              classification,
              category,
              moveSan: move.san,
              bestSan,
              threatSan: threatMove?.san ?? '',
              evaluationCp: evaluationForPlayer,
              lossCp,
              hint1: `Antes de continuar, observe a resposta mais forte disponível nesta posição.`,
              hint2: `A linha principal começa com ${threatMove?.san ?? bestSan}. Verifique se há xeque ou captura.`,
              explanation,
              playerMove,
              showEvaluation: game.trainerShowEvaluation,
            }),
          },
        });
      } catch (error) {
        await this.prisma.gameTrainerAnalysis.update({
          where: { gameId_ply: { gameId, ply: move.ply } },
          data: { status: 'FAILED' },
        });
        throw error;
      }
    }
  }

  private async generateReview(gameId: string, userId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { moves: { orderBy: { ply: 'asc' } } },
    });
    if (!game || game.moves.length === 0) {
      await this.prisma.gameReview.upsert({
        where: { gameId },
        create: { gameId, userId, status: 'COMPLETED', analysisJson: '[]' },
        update: { status: 'COMPLETED', analysisJson: '[]' },
      });
      return;
    }
    await this.prisma.gameReview.upsert({
      where: { gameId },
      create: { gameId, userId, status: 'PENDING', analysisJson: '[]' },
      update: { status: 'PENDING' },
    });
    try {
      const analysis: ReviewMove[] = [];
      for (let index = 0; index < game.moves.length; index += 1) {
        const move = game.moves[index];
        const before = await this.stockfish.analyze(move.fenBefore, game.difficulty, 8);
        const bestBoard = new Chess(move.fenBefore);
        const bestMove = bestBoard.move({
          from: before.bestMove.slice(0, 2) as Square,
          to: before.bestMove.slice(2, 4) as Square,
          promotion: before.bestMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
        });
        const afterBoard = new Chess(move.fenAfter);
        const isCheckmate = afterBoard.isCheckmate();
        const after = isCheckmate || afterBoard.isDraw()
          ? { evaluationCp: isCheckmate ? -10000 : 0 }
          : await this.stockfish.analyze(move.fenAfter, game.difficulty, 8);
        const lossCp = isCheckmate ? 0 : Math.max(0, before.evaluationCp + after.evaluationCp);
        const classification = isCheckmate || lossCp < 20 ? 'best'
          : lossCp < 50 ? 'excellent'
            : lossCp < 100 ? 'good'
              : lossCp < 200 ? 'inaccuracy'
                : lossCp < 400 ? 'mistake' : 'blunder';
        const actualBoard = new Chess(move.fenBefore);
        const actual = actualBoard.move(move.san);
        const isUsersMove = actual?.color === (game.whiteId === userId ? 'w' : 'b');
        const bestSan = bestMove?.san ?? before.bestMove;
        const theme = bestSan.includes('#')
          ? 'xeque-mate'
          : bestSan.includes('+')
            ? 'xeque'
            : bestSan.includes('x')
              ? 'captura-tática'
              : 'cálculo-posicional';
        analysis.push({
          ply: move.ply,
          san: move.san,
          playedUci: actual ? `${actual.from}${actual.to}${actual.promotion ?? ''}` : '',
          bestUci: before.bestMove,
          bestSan,
          theme,
          evaluationBeforeCp: before.evaluationCp,
          evaluationAfterCp: after.evaluationCp,
          lossCp,
          classification: isUsersMove ? classification : 'best',
          principalVariation: before.principalVariation,
          fenBefore: move.fenBefore,
          explanation: isUsersMove
            ? classification === 'best' || classification === 'excellent'
              ? `Bom lance: ${move.san} mantém a posição.`
              : `O motor preferia ${bestMove?.san ?? before.bestMove}. A diferença estimada foi de ${Math.round(lossCp)} centipeões.`
            : `Lance do adversário: ${move.san}.`,
        });
        if (index % 10 === 0) {
          await this.prisma.gameReview.update({
            where: { gameId },
            data: { analysisJson: JSON.stringify(analysis) },
          });
        }
      }
      await this.prisma.gameReview.update({
        where: { gameId },
        data: { status: 'COMPLETED', analysisJson: JSON.stringify(analysis) },
      });
    } catch (error) {
      await this.prisma.gameReview.update({
        where: { gameId },
        data: { status: 'FAILED' },
      });
      throw error;
    }
  }

  private async updateAiRating(
    game: { id: string; mode: string; difficulty: number; whiteId: string | null },
    userId: string,
    result: string,
  ) {
    if (game.mode !== 'AI') return;
    await this.prisma.$transaction(async (tx) => {
      const alreadyRated = await tx.ratingHistory.findUnique({
        where: { gameId_userId: { gameId: game.id, userId } },
      });
      if (alreadyRated) return;
      const profile = await tx.playerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException('Perfil do jogador não encontrado');
      const score = result === '1/2-1/2'
        ? 0.5
        : result === (game.whiteId === userId ? '1-0' : '0-1') ? 1 : 0;
      const expected = 1 / (1 + 10 ** ((game.difficulty - profile.aiRating) / 400));
      const newRating = Math.max(100, profile.aiRating + Math.round(32 * (score - expected)));
      await tx.playerProfile.update({ where: { userId }, data: { aiRating: newRating } });
      await tx.ratingHistory.create({
        data: {
          gameId: game.id,
          userId,
          mode: 'AI',
          ratingBefore: profile.aiRating,
          ratingAfter: newRating,
        },
      });
    });
  }
}
