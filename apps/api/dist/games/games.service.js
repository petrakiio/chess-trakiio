"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var GamesService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GamesService = void 0;
const common_1 = require("@nestjs/common");
const chess_js_1 = require("chess.js");
const node_crypto_1 = require("node:crypto");
const prisma_service_1 = require("../prisma/prisma.service");
const stockfish_service_1 = require("../stockfish/stockfish.service");
let GamesService = GamesService_1 = class GamesService {
    prisma;
    stockfish;
    logger = new common_1.Logger(GamesService_1.name);
    constructor(prisma, stockfish) {
        this.prisma = prisma;
        this.stockfish = stockfish;
    }
    async create(userId, dto) {
        const now = new Date();
        const side = dto.side === 'random' ? ((0, node_crypto_1.randomInt)(2) === 0 ? 'white' : 'black') : dto.side ?? 'white';
        const isAiGame = dto.mode === 'AI';
        const game = await this.prisma.game.create({
            data: {
                mode: dto.mode,
                status: isAiGame ? 'ACTIVE' : 'WAITING',
                whiteId: !isAiGame || side === 'white' ? userId : null,
                blackId: isAiGame && side === 'black' ? userId : null,
                whiteTimeMs: dto.timeMs,
                blackTimeMs: dto.timeMs,
                difficulty: Math.min(2800, Math.max(300, dto.difficulty ?? 1200)),
                startedAt: isAiGame ? now : null,
                lastMoveAt: isAiGame ? now : null,
            },
        });
        if (isAiGame && side === 'black') {
            const engineMove = await this.stockfish.analyze(game.fen, game.difficulty, 9);
            const board = new chess_js_1.Chess(game.fen);
            const move = board.move({
                from: engineMove.bestMove.slice(0, 2),
                to: engineMove.bestMove.slice(2, 4),
                promotion: engineMove.bestMove[4],
            });
            if (!move)
                throw new common_1.BadRequestException('Stockfish retornou um movimento inválido');
            return this.prisma.$transaction(async (tx) => {
                await tx.gameMove.create({
                    data: {
                        gameId: game.id,
                        ply: 1,
                        san: move.san,
                        fenBefore: game.fen,
                        fenAfter: board.fen(),
                    },
                });
                return tx.game.update({
                    where: { id: game.id },
                    data: { fen: board.fen(), pgn: board.pgn(), lastMoveAt: new Date() },
                });
            });
        }
        return game;
    }
    async findOne(gameId, userId) {
        let game = await this.prisma.game.findUnique({
            where: { id: gameId },
            include: { moves: { orderBy: { ply: 'asc' } } },
        });
        if (!game)
            throw new common_1.NotFoundException('Partida não encontrada');
        if (userId && game.whiteId !== userId && game.blackId !== userId) {
            throw new common_1.ForbiddenException('Você não participa desta partida');
        }
        if (game.status === 'ACTIVE' && game.lastMoveAt) {
            const whiteToMove = new chess_js_1.Chess(game.fen).turn() === 'w';
            const remaining = whiteToMove ? game.whiteTimeMs : game.blackTimeMs;
            if (remaining - (Date.now() - game.lastMoveAt.getTime()) <= 0) {
                const result = whiteToMove ? '0-1' : '1-0';
                game = await this.prisma.game.update({
                    where: { id: gameId },
                    data: {
                        status: 'FINISHED',
                        result,
                        whiteTimeMs: whiteToMove ? 0 : game.whiteTimeMs,
                        blackTimeMs: whiteToMove ? game.blackTimeMs : 0,
                    },
                    include: { moves: { orderBy: { ply: 'asc' } } },
                });
                if (userId && game.mode === 'AI')
                    await this.updateAiRating(game, userId, result);
                if (userId)
                    this.scheduleReview(gameId, userId);
            }
        }
        return game;
    }
    async listForUser(userId) {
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
    async joinMatchmaking(userId) {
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
            if (!waiting)
                break;
            const now = new Date();
            const joined = await this.prisma.game.updateMany({
                where: { id: waiting.id, status: 'WAITING', blackId: null, whiteId: { not: userId } },
                data: { blackId: userId, status: 'ACTIVE', startedAt: now, lastMoveAt: now },
            });
            if (joined.count)
                return this.findOne(waiting.id, userId);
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
    async move(gameId, userId, dto) {
        const game = await this.prisma.game.findUnique({
            where: { id: gameId },
            include: { moves: { orderBy: { ply: 'asc' } } },
        });
        if (!game)
            throw new common_1.NotFoundException('Partida não encontrada');
        if (game.status !== 'ACTIVE')
            throw new common_1.BadRequestException('A partida não está ativa');
        if (game.whiteId !== userId && game.blackId !== userId)
            throw new common_1.ForbiddenException();
        const chess = new chess_js_1.Chess(game.fen);
        const isWhite = chess.turn() === 'w';
        const isUsersTurn = (isWhite ? game.whiteId : game.blackId) === userId;
        if (!isUsersTurn)
            throw new common_1.ForbiddenException('Não é sua vez');
        const now = new Date();
        const elapsed = Math.max(0, now.getTime() - (game.lastMoveAt?.getTime() ?? now.getTime()));
        let whiteTimeMs = game.whiteTimeMs - (isWhite ? elapsed : 0);
        let blackTimeMs = game.blackTimeMs - (isWhite ? 0 : elapsed);
        if (whiteTimeMs <= 0 || blackTimeMs <= 0) {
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
            if (game.mode === 'AI')
                await this.updateAiRating(game, userId, winner);
            this.scheduleReview(finished.id, userId);
            throw new common_1.BadRequestException('Seu tempo acabou');
        }
        const fenBefore = chess.fen();
        const played = this.makeMove(chess, dto);
        let result = this.resultFor(chess);
        const movesToPersist = [
            { ply: game.moves.length + 1, san: played.san, fenBefore, fenAfter: chess.fen() },
        ];
        if (game.mode === 'AI' && !result) {
            const engineMove = await this.stockfish.analyze(chess.fen(), game.difficulty, 9);
            const aiFenBefore = chess.fen();
            const aiMove = chess.move({
                from: engineMove.bestMove.slice(0, 2),
                to: engineMove.bestMove.slice(2, 4),
                promotion: engineMove.bestMove[4],
            });
            if (!aiMove)
                throw new common_1.BadRequestException('Stockfish retornou um movimento inválido');
            movesToPersist.push({
                ply: game.moves.length + 2,
                san: aiMove.san,
                fenBefore: aiFenBefore,
                fenAfter: chess.fen(),
            });
            result = this.resultFor(chess);
        }
        const updated = await this.prisma.$transaction(async (tx) => {
            await tx.gameMove.createMany({
                data: movesToPersist.map((move) => ({ gameId, ...move })),
            });
            return tx.game.update({
                where: { id: gameId },
                data: {
                    fen: chess.fen(),
                    pgn: chess.pgn(),
                    status: result ? 'FINISHED' : 'ACTIVE',
                    result,
                    whiteTimeMs: Math.max(0, whiteTimeMs),
                    blackTimeMs: Math.max(0, blackTimeMs),
                    lastMoveAt: now,
                },
            });
        });
        if (result) {
            if (game.mode === 'AI')
                await this.updateAiRating(game, userId, result);
            this.scheduleReview(gameId, userId);
        }
        return {
            gameId,
            moves: movesToPersist.map(({ san, fenAfter }) => ({ san, fen: fenAfter })),
            fen: updated.fen,
            status: updated.status,
            result: updated.result,
            whiteTimeMs: updated.whiteTimeMs,
            blackTimeMs: updated.blackTimeMs,
        };
    }
    async resign(gameId, userId) {
        const game = await this.findOne(gameId, userId);
        if (game.status !== 'ACTIVE')
            throw new common_1.BadRequestException('A partida não está ativa');
        const result = game.whiteId === userId ? '0-1' : '1-0';
        await this.prisma.game.update({
            where: { id: gameId },
            data: { status: 'ABANDONED', result },
        });
        if (game.mode === 'AI')
            await this.updateAiRating(game, userId, result);
        this.scheduleReview(gameId, userId);
        return { status: 'ABANDONED', result };
    }
    async review(gameId, userId) {
        const game = await this.findOne(gameId, userId);
        if (game.status === 'ACTIVE' || game.status === 'WAITING') {
            throw new common_1.BadRequestException('A revisão fica disponível após o término da partida');
        }
        const stored = await this.prisma.gameReview.findUnique({ where: { gameId } });
        if (stored?.status === 'COMPLETED')
            return JSON.parse(stored.analysisJson);
        if (stored?.status === 'PENDING')
            return { status: 'PENDING' };
        await this.generateReview(gameId, userId);
        const result = await this.prisma.gameReview.findUnique({ where: { gameId } });
        return result?.status === 'COMPLETED'
            ? JSON.parse(result.analysisJson)
            : { status: result?.status ?? 'PENDING' };
    }
    async dashboard(userId) {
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
        if (!user)
            throw new common_1.NotFoundException('Usuário não encontrado');
        const completed = games.filter((game) => game.status === 'FINISHED' || game.status === 'ABANDONED');
        const wins = completed.filter((game) => game.result === (game.whiteId === userId ? '1-0' : '0-1')).length;
        const draws = completed.filter((game) => game.result === '1/2-1/2').length;
        const reviewMoves = reviews.flatMap((review) => {
            try {
                return JSON.parse(review.analysisJson);
            }
            catch {
                return [];
            }
        });
        const missed = reviewMoves.filter((move) => move.classification === 'mistake' || move.classification === 'blunder');
        const themes = missed.reduce((result, move) => {
            result[move.theme] = (result[move.theme] ?? 0) + 1;
            return result;
        }, {});
        const trainingByCategory = attempts.reduce((result, attempt) => {
            const item = result[attempt.category] ?? { correct: 0, total: 0 };
            item.total += 1;
            if (attempt.correct)
                item.correct += 1;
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
    async trainingExercise(userId) {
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
            const entries = JSON.parse(review.analysisJson);
            const candidate = entries.find((entry) => (entry.classification === 'mistake' || entry.classification === 'blunder' || entry.classification === 'inaccuracy')
                && !solvedKeys.has(`${review.gameId}:${entry.ply}`));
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
    async answerTraining(userId, gameId, ply, moveUci, elapsedMs) {
        const review = await this.prisma.gameReview.findFirst({
            where: { gameId, userId, status: 'COMPLETED' },
        });
        if (!review)
            throw new common_1.NotFoundException('Exercício de revisão não encontrado');
        const exercise = JSON.parse(review.analysisJson).find((move) => move.ply === ply);
        if (!exercise)
            throw new common_1.NotFoundException('Exercício não encontrado');
        let submitted = moveUci.toLowerCase();
        try {
            const board = new chess_js_1.Chess(exercise.fenBefore);
            const result = board.move({
                from: submitted.slice(0, 2),
                to: submitted.slice(2, 4),
                promotion: submitted[4],
            });
            submitted = result ? `${result.from}${result.to}${result.promotion ?? ''}` : '';
        }
        catch {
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
    makeMove(chess, dto) {
        try {
            const move = chess.move({ from: dto.from, to: dto.to, promotion: dto.promotion });
            if (move)
                return move;
        }
        catch {
            throw new common_1.BadRequestException('Movimento ilegal');
        }
        throw new common_1.BadRequestException('Movimento ilegal');
    }
    resultFor(chess) {
        if (chess.isCheckmate())
            return chess.turn() === 'w' ? '0-1' : '1-0';
        if (chess.isStalemate() || chess.isDraw())
            return '1/2-1/2';
        return null;
    }
    scheduleReview(gameId, userId) {
        void this.generateReview(gameId, userId).catch((error) => {
            this.logger.error(`Falha ao gerar revisão de ${gameId}`, error instanceof Error ? error.stack : String(error));
        });
    }
    async generateReview(gameId, userId) {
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
            const analysis = [];
            for (let index = 0; index < game.moves.length; index += 1) {
                const move = game.moves[index];
                const before = await this.stockfish.analyze(move.fenBefore, game.difficulty, 8);
                const bestBoard = new chess_js_1.Chess(move.fenBefore);
                const bestMove = bestBoard.move({
                    from: before.bestMove.slice(0, 2),
                    to: before.bestMove.slice(2, 4),
                    promotion: before.bestMove[4],
                });
                const afterBoard = new chess_js_1.Chess(move.fenAfter);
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
                const actualBoard = new chess_js_1.Chess(move.fenBefore);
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
        }
        catch (error) {
            await this.prisma.gameReview.update({
                where: { gameId },
                data: { status: 'FAILED' },
            });
            throw error;
        }
    }
    async updateAiRating(game, userId, result) {
        if (game.mode !== 'AI')
            return;
        await this.prisma.$transaction(async (tx) => {
            const alreadyRated = await tx.ratingHistory.findUnique({
                where: { gameId_userId: { gameId: game.id, userId } },
            });
            if (alreadyRated)
                return;
            const profile = await tx.playerProfile.findUnique({ where: { userId } });
            if (!profile)
                throw new common_1.NotFoundException('Perfil do jogador não encontrado');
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
};
exports.GamesService = GamesService;
exports.GamesService = GamesService = GamesService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        stockfish_service_1.StockfishService])
], GamesService);
