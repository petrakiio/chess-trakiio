"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const chess_js_1 = require("chess.js");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const stockfish_service_1 = require("../stockfish/stockfish.service");
const dtos_1 = require("./dtos");
const games_service_1 = require("./games.service");
describe('Chess rules', () => {
    it.each([10, 1234, 2800])('accepts Stockfish rating %i', async (difficulty) => {
        const dto = (0, class_transformer_1.plainToInstance)(dtos_1.CreateGameDto, { mode: 'AI', timeMs: 300000, difficulty });
        await expect((0, class_validator_1.validate)(dto)).resolves.toHaveLength(0);
    });
    it.each([9, 2801, 1200.5])('rejects invalid Stockfish rating %s', async (difficulty) => {
        const dto = (0, class_transformer_1.plainToInstance)(dtos_1.CreateGameDto, { mode: 'AI', timeMs: 300000, difficulty });
        const errors = await (0, class_validator_1.validate)(dto);
        expect(errors.some((error) => error.property === 'difficulty')).toBe(true);
    });
    it.each([10, 1234, 2800])('persists Stockfish rating %i unchanged', async (difficulty) => {
        const create = jest.fn().mockResolvedValue({ id: 'ai-game' });
        const prisma = { game: { create } };
        const service = new games_service_1.GamesService(prisma, {});
        await service.create('player', {
            mode: 'AI',
            timeMs: 300000,
            side: 'white',
            difficulty,
        });
        expect(create).toHaveBeenCalledWith({
            data: expect.objectContaining({ mode: 'AI', whiteId: 'player', difficulty }),
        });
    });
    it('validates a legal opening and rejects an illegal move', () => {
        const chess = new chess_js_1.Chess();
        expect(chess.move({ from: 'e2', to: 'e4' }).san).toBe('e4');
        expect(() => chess.move({ from: 'e4', to: 'e5' })).toThrow();
    });
    const specialMoveCases = [
        {
            label: 'capture',
            fen: '4k3/8/8/8/8/8/1p6/KR6 w - - 0 1',
            from: 'b1',
            to: 'b2',
            expectedSan: 'Rxb2',
        },
        {
            label: 'castling',
            fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
            from: 'e1',
            to: 'g1',
            expectedSan: 'O-O',
        },
        {
            label: 'promotion',
            fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
            from: 'a7',
            to: 'a8',
            promotion: 'q',
            expectedSan: 'a8=Q+',
        },
    ];
    it.each(specialMoveCases)('persists $label moves with their resulting FEN, SAN, PGN, and clocks', async ({ fen, from, to, promotion, expectedSan, }) => {
        const game = {
            id: 'rules-game',
            mode: 'CLASSIC',
            status: 'ACTIVE',
            fen,
            pgn: '',
            whiteId: 'player',
            blackId: 'opponent',
            engineThinking: false,
            engineError: null,
            positionVersion: 3,
            whiteTimeMs: 300000,
            blackTimeMs: 300000,
            incrementMs: 0,
            lastMoveAt: new Date(),
            moves: [],
        };
        const expectedBoard = new chess_js_1.Chess(fen);
        const expectedMove = expectedBoard.move({ from, to, promotion });
        const createdMove = jest.fn().mockResolvedValue({});
        const updatedGame = {
            ...game,
            fen: expectedBoard.fen(),
            pgn: expectedBoard.pgn(),
            positionVersion: 4,
            moves: [],
        };
        const transaction = {
            gameMove: { create: createdMove },
            game: {
                updateMany: jest.fn().mockResolvedValue({ count: 1 }),
                findUniqueOrThrow: jest.fn().mockResolvedValue(updatedGame),
            },
        };
        const prisma = {
            game: { findUnique: jest.fn().mockResolvedValue(game) },
            $transaction: jest.fn((callback) => callback(transaction)),
        };
        const service = new games_service_1.GamesService(prisma, {});
        const response = await service.move('rules-game', 'player', { from, to, promotion });
        expect(response.fen).toBe(expectedBoard.fen());
        expect(response.moves[0].san).toBe(expectedSan ?? expectedMove.san);
        expect(updatedGame.pgn).toContain(expectedMove.san);
        expect(createdMove).toHaveBeenCalledWith({
            data: expect.objectContaining({
                san: expectedMove.san,
                fenBefore: fen,
                fenAfter: expectedBoard.fen(),
                whiteTimeBeforeMs: expect.any(Number),
                blackTimeBeforeMs: expect.any(Number),
            }),
        });
    });
    describe('GamesService untimed matches', () => {
        it('accepts legal moves without a clock even when the stored clock values are zero', async () => {
            const game = {
                id: 'untimed-game',
                mode: 'UNTIMED',
                status: 'ACTIVE',
                fen: new chess_js_1.Chess().fen(),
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
            const expectedBoard = new chess_js_1.Chess();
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
                $transaction: jest.fn((callback) => callback(tx)),
            };
            const service = new games_service_1.GamesService(prisma, {});
            await expect(service.move(game.id, 'player', { from: 'e2', to: 'e4' }))
                .resolves.toMatchObject({ status: 'ACTIVE', fen: updated.fen, whiteTimeMs: 0 });
        });
    });
    it('detects checkmate', () => {
        const chess = new chess_js_1.Chess();
        chess.move('f3');
        chess.move('e5');
        chess.move('g4');
        chess.move('d8h4');
        expect(chess.isCheckmate()).toBe(true);
    });
    it('returns a legal move from the bundled Stockfish engine', async () => {
        const engine = new stockfish_service_1.StockfishService();
        const chess = new chess_js_1.Chess();
        const result = await engine.analyze(chess.fen(), 1200, 5, { moveTimeMs: 200 });
        expect(result.bestMove).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
        expect(() => chess.move({
            from: result.bestMove.slice(0, 2),
            to: result.bestMove.slice(2, 4),
            promotion: result.bestMove[4],
        })).not.toThrow();
    });
});
