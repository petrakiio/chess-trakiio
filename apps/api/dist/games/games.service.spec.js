"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const chess_js_1 = require("chess.js");
const stockfish_service_1 = require("../stockfish/stockfish.service");
describe('Chess rules', () => {
    it('validates a legal opening and rejects an illegal move', () => {
        const chess = new chess_js_1.Chess();
        expect(chess.move({ from: 'e2', to: 'e4' }).san).toBe('e4');
        expect(() => chess.move({ from: 'e4', to: 'e5' })).toThrow();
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
        const result = await engine.analyze(chess.fen(), 1200, 5);
        expect(result.bestMove).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
        expect(() => chess.move({
            from: result.bestMove.slice(0, 2),
            to: result.bestMove.slice(2, 4),
            promotion: result.bestMove[4],
        })).not.toThrow();
    });
});
