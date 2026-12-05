import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';

const findEngine = (require('stockfish') as { findEngine(name: string): string }).findEngine;

export interface EngineResult {
  bestMove: string;
  evaluationCp: number;
  mateIn: number | null;
  principalVariation: string[];
}

export interface AnalysisOptions {
  moveTimeMs?: number;
  multiPv?: number;
  signal?: AbortSignal;
}

export interface ThinkingBudget {
  moveTimeMs: number;
  depth: number;
  multiPv: number;
  complexity: number;
}

export function planThinkingBudget(
  fen: string,
  estimatedRating: number,
  random = Math.random,
  remainingMs = Number.POSITIVE_INFINITY,
): ThinkingBudget {
  const rating = Math.min(2800, Math.max(300, estimatedRating));
  const [minimum, maximum] = rating <= 600 ? [180, 420]
    : rating <= 1000 ? [300, 720]
      : rating <= 1500 ? [500, 1150]
        : rating <= 2000 ? [750, 1750]
          : rating <= 2400 ? [1050, 2450]
            : [1350, 3200];
  const board = new Chess(fen);
  const legalMoves = board.moves({ verbose: true });
  const tacticalMoves = legalMoves.filter((move) => move.captured || move.promotion).length;
  const complexity = Math.min(
    1.65,
    Math.max(0.7, 0.72 + legalMoves.length / 45 + tacticalMoves / 12 + (board.isCheck() ? 0.18 : 0)),
  );
  const variation = minimum + Math.max(0, Math.min(0.999999, random())) * (maximum - minimum);
  const requested = Math.round(variation * complexity);
  const clockCap = Number.isFinite(remainingMs) ? Math.max(100, remainingMs - 100) : 4000;
  const moveTimeMs = Math.max(100, Math.min(4000, requested, clockCap));

  return {
    moveTimeMs,
    depth: Math.max(5, Math.min(14, Math.round(6 + (rating - 300) / 300))),
    multiPv: complexity >= 1.35 && rating >= 1100 ? 2 : 1,
    complexity,
  };
}

@Injectable()
export class StockfishService {
  analyze(
    fen: string,
    estimatedRating = 1800,
    depth = 10,
    options: AnalysisOptions = {},
  ): Promise<EngineResult> {
    if (options.signal?.aborted) {
      return Promise.reject(options.signal.reason instanceof Error
        ? options.signal.reason
        : new Error('Stockfish analysis aborted'));
    }
    return new Promise((resolve, reject) => {
      const child = spawn(global.process.execPath, [findEngine('lite-single')], {
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const lines = createInterface({ input: child.stdout });
      let settled = false;
      let evaluationCp = 0;
      let mateIn: number | null = null;
      let principalVariation: string[] = [];
      const abort = () => finish(
        options.signal?.reason instanceof Error
          ? options.signal.reason
          : new Error('Stockfish analysis aborted'),
      );

      const finish = (error?: Error, result?: EngineResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', abort);
        lines.close();
        if (!child.killed) child.kill();
        if (error) reject(error);
        else if (result) resolve(result);
      };

      const timeout = setTimeout(
        () => finish(new ServiceUnavailableException('Stockfish excedeu o tempo de análise')),
        options.moveTimeMs === undefined ? 15000 : Math.max(5000, options.moveTimeMs + 3000),
      );

      child.once('error', () => finish(new ServiceUnavailableException('Não foi possível iniciar o Stockfish')));
      child.once('exit', (code) => {
        if (!settled && code !== 0) {
          finish(new ServiceUnavailableException('O processo Stockfish terminou inesperadamente'));
        }
      });

      options.signal?.addEventListener('abort', abort, { once: true });
      if (options.signal?.aborted) {
        abort();
        return;
      }
      lines.on('line', (line) => {
        if (line === 'uciok') {
          const limitedElo = Math.min(2800, Math.max(1320, estimatedRating));
          const skill = estimatedRating < 1320
            ? Math.round((Math.max(300, estimatedRating) - 300) / 102)
            : 20;
          child.stdin.write(`setoption name UCI_LimitStrength value true\n`);
          child.stdin.write(`setoption name UCI_Elo value ${limitedElo}\n`);
          child.stdin.write(`setoption name Skill Level value ${skill}\n`);
          child.stdin.write(`setoption name MultiPV value ${Math.max(1, Math.min(3, options.multiPv ?? 1))}\n`);
          child.stdin.write('isready\n');
        } else if (line === 'readyok') {
          child.stdin.write(`position fen ${fen}\n`);
          child.stdin.write(options.moveTimeMs === undefined
            ? `go depth ${Math.min(14, Math.max(5, depth))}\n`
            : `go movetime ${Math.max(100, options.moveTimeMs)}\n`);
        } else if (line.startsWith('info ')) {
          const multipv = Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1);
          if (multipv !== 1) return;
          const score = line.match(/\bscore cp (-?\d+)/);
          const mate = line.match(/\bscore mate (-?\d+)/);
          const pv = line.match(/\bpv (.+)$/);
          if (score) {
            evaluationCp = Number(score[1]);
            mateIn = null;
          }
          if (mate) {
            mateIn = Number(mate[1]);
            evaluationCp = mateIn > 0 ? 10000 : -10000;
          }
          if (pv) principalVariation = pv[1].split(' ');
        } else if (line.startsWith('bestmove ')) {
          const bestMove = line.split(' ')[1];
          if (!bestMove || bestMove === '(none)' || bestMove === '0000') {
            finish(new ServiceUnavailableException('Stockfish não encontrou um lance legal'));
            return;
          }
          finish(undefined, { bestMove, evaluationCp, mateIn, principalVariation });
        }
      });

      child.stdin.write('uci\n');
    });
  }
}
