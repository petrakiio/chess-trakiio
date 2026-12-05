import { Chess } from 'chess.js';
import {
  chooseEngineMove,
  getEngineSkillLevel,
  StockfishService,
  planThinkingBudget,
} from './stockfish.service';

describe('Stockfish thinking budget', () => {
  const startingPosition = new Chess().fen();

  it.each([
    [10, 100, 240],
    [300, 150, 360],
    [800, 240, 650],
    [1300, 500, 1150],
    [1800, 750, 1750],
    [2300, 1050, 2450],
    [2700, 1350, 3200],
  ])('uses the rating band for %i Elo', (rating, minimum, maximum) => {
    const budget = planThinkingBudget(startingPosition, rating, () => 0, 10000);
    expect(budget.moveTimeMs).toBeGreaterThanOrEqual(minimum);
    expect(budget.moveTimeMs).toBeLessThanOrEqual(maximum * 1.65);
  });

  it('maps the expanded rating range to supported Stockfish skill levels', () => {
    expect(getEngineSkillLevel(10)).toBe(0);
    expect(getEngineSkillLevel(300)).toBeGreaterThan(0);
    expect(getEngineSkillLevel(1319)).toBe(10);
    expect(getEngineSkillLevel(1320)).toBe(10);
    expect(getEngineSkillLevel(1400)).toBe(11);
    expect(getEngineSkillLevel(2800)).toBe(20);
  });

  it('reduces actual move strength progressively at very low ratings', () => {
    const result = {
      bestMove: 'e2e4',
      candidates: [
        { bestMove: 'e2e4', evaluationCp: 20, mateIn: null, principalVariation: ['e2e4'] },
        { bestMove: 'd2d4', evaluationCp: 15, mateIn: null, principalVariation: ['d2d4'] },
      ],
    };
    const legalMoves = ['e2e4', 'd2d4', 'g1f3'];

    expect(chooseEngineMove(result, 2800, legalMoves, () => 0)).toBe('e2e4');
    expect(chooseEngineMove(result, 1000, legalMoves, () => 0)).toBe('e2e4');
    expect(chooseEngineMove(result, 500, legalMoves, (() => {
      const values = [0.99, 0, 0];
      return () => values.shift() ?? 0;
    })())).toBe('d2d4');
    expect(chooseEngineMove(result, 10, legalMoves, () => 0)).toBe('e2e4');
    expect(chooseEngineMove(result, 10, legalMoves, (() => {
      const values = [0, 0.9];
      return () => values.shift() ?? 0;
    })())).toBe('g1f3');
  });

  it('varies time across positions and draws without relying on fixed delay', () => {
    const fast = planThinkingBudget(startingPosition, 1400, () => 0, 10000);
    const varied = planThinkingBudget(startingPosition, 1400, () => 0.9, 10000);
    const complex = planThinkingBudget(
      'r3k2r/ppp2ppp/2n1bn2/3qp3/3PP3/2N1BN2/PPP2PPP/R2QK2R w KQkq - 0 1',
      1400,
      () => 0.9,
      10000,
    );

    expect(varied.moveTimeMs).toBeGreaterThan(fast.moveTimeMs);
    expect(complex.complexity).toBeGreaterThan(fast.complexity);
  });

  it('respects the available clock budget', () => {
    const budget = planThinkingBudget(startingPosition, 2800, () => 0.9, 500);
    expect(budget.moveTimeMs).toBeLessThanOrEqual(400);
  });

  it('cancels a running UCI search when its position becomes obsolete', async () => {
    const engine = new StockfishService();
    const controller = new AbortController();
    const analysis = engine.analyze(startingPosition, 1200, 8, {
      moveTimeMs: 1000,
      signal: controller.signal,
    });

    controller.abort(new Error('position replaced'));
    await expect(analysis).rejects.toThrow('position replaced');
  });

  it.each([10, 2800])('runs the real Stockfish engine at rating %i', async (rating) => {
    const engine = new StockfishService();
    const result = await engine.analyze(startingPosition, rating, 5, {
      moveTimeMs: rating < 1000 ? 300 : 120,
      multiPv: rating < 1000 ? 3 : 1,
    });

    expect(new Chess(startingPosition).moves({ verbose: true }).some((move) =>
      `${move.from}${move.to}${move.promotion ?? ''}` === result.bestMove,
    )).toBe(true);
    expect(result.candidates.length).toBeGreaterThanOrEqual(rating < 1000 ? 2 : 1);
  });
});
