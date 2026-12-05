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
Object.defineProperty(exports, "__esModule", { value: true });
exports.GamesService = void 0;
const common_1 = require("@nestjs/common");
const chess_js_1 = require("chess.js");
const prisma_service_1 = require("../prisma/prisma.service");
let GamesService = class GamesService {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async create(userId, dto) {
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
    async findOne(gameId) {
        const game = await this.prisma.game.findUnique({
            where: { id: gameId },
            include: { moves: { orderBy: { ply: 'asc' } } },
        });
        if (!game)
            throw new common_1.NotFoundException('Partida não encontrada');
        return game;
    }
    async move(gameId, userId, dto) {
        const game = await this.prisma.game.findUnique({ where: { id: gameId }, include: { moves: true } });
        if (!game)
            throw new common_1.NotFoundException('Partida não encontrada');
        if (game.status !== 'ACTIVE')
            throw new common_1.BadRequestException('A partida não está ativa');
        if (game.whiteId !== userId && game.blackId !== userId)
            throw new common_1.ForbiddenException();
        const chess = new chess_js_1.Chess(game.fen);
        const expectedSide = chess.turn() === 'w' ? game.whiteId : game.blackId;
        if (expectedSide !== userId)
            throw new common_1.ForbiddenException('Não é sua vez');
        let move;
        try {
            move = chess.move({ from: dto.from, to: dto.to, promotion: dto.promotion });
        }
        catch {
            throw new common_1.BadRequestException('Movimento ilegal');
        }
        if (!move)
            throw new common_1.BadRequestException('Movimento ilegal');
        const status = chess.isCheckmate() || chess.isStalemate() || chess.isDraw() ? 'FINISHED' : 'ACTIVE';
        let result = null;
        if (chess.isCheckmate())
            result = chess.turn() === 'w' ? '0-1' : '1-0';
        if (chess.isStalemate() || chess.isDraw())
            result = '1/2-1/2';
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
};
exports.GamesService = GamesService;
exports.GamesService = GamesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], GamesService);
