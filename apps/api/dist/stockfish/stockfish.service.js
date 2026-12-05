"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StockfishService = void 0;
const common_1 = require("@nestjs/common");
const node_child_process_1 = require("node:child_process");
const node_readline_1 = require("node:readline");
const findEngine = require('stockfish').findEngine;
let StockfishService = class StockfishService {
    analyze(fen, estimatedRating = 1800, depth = 10) {
        return new Promise((resolve, reject) => {
            const process = (0, node_child_process_1.spawn)(global.process.execPath, [findEngine('lite-single')], {
                stdio: ['pipe', 'pipe', 'ignore'],
            });
            const lines = (0, node_readline_1.createInterface)({ input: process.stdout });
            let settled = false;
            let evaluationCp = 0;
            let mateIn = null;
            let principalVariation = [];
            const finish = (error, result) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timeout);
                lines.close();
                process.kill();
                if (error)
                    reject(error);
                else if (result)
                    resolve(result);
            };
            const timeout = setTimeout(() => finish(new common_1.ServiceUnavailableException('Stockfish excedeu o tempo de análise')), 15000);
            process.once('error', () => finish(new common_1.ServiceUnavailableException('Não foi possível iniciar o Stockfish')));
            process.once('exit', (code) => {
                if (!settled && code !== 0) {
                    finish(new common_1.ServiceUnavailableException('O processo Stockfish terminou inesperadamente'));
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
                }
                else if (line === 'readyok') {
                    process.stdin.write(`position fen ${fen}\ngo depth ${Math.min(12, Math.max(5, depth))}\n`);
                }
                else if (line.startsWith('info ')) {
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
                    if (pv)
                        principalVariation = pv[1].split(' ');
                }
                else if (line.startsWith('bestmove ')) {
                    const bestMove = line.split(' ')[1];
                    if (!bestMove || bestMove === '(none)' || bestMove === '0000') {
                        finish(new common_1.ServiceUnavailableException('Stockfish não encontrou um lance legal'));
                        return;
                    }
                    finish(undefined, { bestMove, evaluationCp, mateIn, principalVariation });
                }
            });
            process.stdin.write('uci\n');
        });
    }
};
exports.StockfishService = StockfishService;
exports.StockfishService = StockfishService = __decorate([
    (0, common_1.Injectable)()
], StockfishService);
