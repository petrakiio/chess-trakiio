import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const findEngine = (require('stockfish') as { findEngine(name: string): string }).findEngine;

export interface EngineResult {
  bestMove: string;
  evaluationCp: number;
  mateIn: number | null;
  principalVariation: string[];
}

@Injectable()
export class StockfishService {
  analyze(fen: string, estimatedRating = 1800, depth = 10): Promise<EngineResult> {
    return new Promise((resolve, reject) => {
      const process = spawn(global.process.execPath, [findEngine('lite-single')], {
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const lines = createInterface({ input: process.stdout });
      let settled = false;
      let evaluationCp = 0;
      let mateIn: number | null = null;
      let principalVariation: string[] = [];

      const finish = (error?: Error, result?: EngineResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        lines.close();
        process.kill();
        if (error) reject(error);
        else if (result) resolve(result);
      };

      const timeout = setTimeout(
        () => finish(new ServiceUnavailableException('Stockfish excedeu o tempo de análise')),
        15000,
      );

      process.once('error', () => finish(new ServiceUnavailableException('Não foi possível iniciar o Stockfish')));
      process.once('exit', (code) => {
        if (!settled && code !== 0) {
          finish(new ServiceUnavailableException('O processo Stockfish terminou inesperadamente'));
        }
      });

      lines.on('line', (line) => {
        if (line === 'uciok') {
          const limitedElo = Math.min(2800, Math.max(1320, estimatedRating));
          const skill = estimatedRating < 1320
            ? Math.round((Math.max(300, estimatedRating) - 300) / 102)
            : 20;
          process.stdin.write(`setoption name UCI_LimitStrength value true\n`);
          process.stdin.write(`setoption name UCI_Elo value ${limitedElo}\n`);
          process.stdin.write(`setoption name Skill Level value ${skill}\n`);
          process.stdin.write('isready\n');
        } else if (line === 'readyok') {
          process.stdin.write(`position fen ${fen}\ngo depth ${Math.min(12, Math.max(5, depth))}\n`);
        } else if (line.startsWith('info ')) {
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

      process.stdin.write('uci\n');
    });
  }
}
