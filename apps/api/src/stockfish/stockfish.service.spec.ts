import { Chess } from 'chess.js';
import { StockfishService, planThinkingBudget } from './stockfish.service';

describe('Stockfish thinking budget', () => {
  const startingPosition = new Chess().fen();

  it.each([
    [300, 180, 420],
    [800, 300, 720],
    [1300, 500, 1150],
    [1800, 750, 1750],
    [2300, 1050, 2450],
    [2700, 1350, 3200],
  ])('uses the rating band for %i Elo', (rating, minimum, maximum) => {
    const budget = planThinkingBudget(startingPosition, rating, () => 0, 10000);
    expect(budget.moveTimeMs).toBeGreaterThanOrEqual(minimum);
    expect(budget.moveTimeMs).toBeLessThanOrEqual(maximum * 1.65);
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
});
