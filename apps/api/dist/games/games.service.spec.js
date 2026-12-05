"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const chess_js_1 = require("chess.js");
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
});
