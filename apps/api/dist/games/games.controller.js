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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GamesController = void 0;
const common_1 = require("@nestjs/common");
const auth_service_1 = require("../auth/auth.service");
const dtos_1 = require("./dtos");
const games_service_1 = require("./games.service");
let GamesController = class GamesController {
    games;
    auth;
    constructor(games, auth) {
        this.games = games;
        this.auth = auth;
    }
    async userId(headers) {
        const authorization = headers.authorization;
        if (!authorization?.startsWith('Bearer '))
            throw new common_1.UnauthorizedException();
        const payload = await this.auth.verifyAccess(authorization.slice(7));
        return payload.sub;
    }
    async dashboard(headers) {
        return this.games.dashboard(await this.userId(headers));
    }
    async trainingExercise(headers) {
        return this.games.trainingExercise(await this.userId(headers));
    }
    async trainerProgress(headers) {
        return this.games.trainerProgress(await this.userId(headers));
    }
    async recordTraining(headers, dto) {
        return this.games.answerTraining(await this.userId(headers), dto.gameId, dto.ply, dto.moveUci, dto.elapsedMs);
    }
    async list(headers) {
        return this.games.listForUser(await this.userId(headers));
    }
    async joinMatchmaking(headers) {
        return this.games.joinMatchmaking(await this.userId(headers));
    }
    async create(headers, dto) {
        return this.games.create(await this.userId(headers), dto);
    }
    async findOne(headers, id) {
        return this.games.findOne(id, await this.userId(headers));
    }
    async review(headers, id) {
        return this.games.review(id, await this.userId(headers));
    }
    async trainerAnalysis(headers, id, level) {
        const parsedLevel = level === undefined ? 0 : Number(level);
        if (!Number.isInteger(parsedLevel) || parsedLevel < 0 || parsedLevel > 3) {
            throw new common_1.BadRequestException('Nível de dica inválido');
        }
        return this.games.trainerAnalysis(id, await this.userId(headers), parsedLevel);
    }
    async resign(headers, id) {
        return this.games.resign(id, await this.userId(headers));
    }
    async retryEngine(headers, id) {
        return this.games.retryEngineMove(id, await this.userId(headers));
    }
    async move(headers, id, dto) {
        return this.games.move(id, await this.userId(headers), dto);
    }
    async takeback(headers, id) {
        return this.games.takeback(id, await this.userId(headers));
    }
};
exports.GamesController = GamesController;
__decorate([
    (0, common_1.Get)('dashboard'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "dashboard", null);
__decorate([
    (0, common_1.Get)('training/exercise'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "trainingExercise", null);
__decorate([
    (0, common_1.Get)('training/progress'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "trainerProgress", null);
__decorate([
    (0, common_1.Post)('training/attempt'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, dtos_1.TrainingAttemptDto]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "recordTraining", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('matchmaking'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "joinMatchmaking", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, dtos_1.CreateGameDto]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "findOne", null);
__decorate([
    (0, common_1.Get)(':id/review'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "review", null);
__decorate([
    (0, common_1.Get)(':id/trainer'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Query)('level')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "trainerAnalysis", null);
__decorate([
    (0, common_1.Post)(':id/resign'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "resign", null);
__decorate([
    (0, common_1.Post)(':id/engine/retry'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "retryEngine", null);
__decorate([
    (0, common_1.Post)(':id/moves'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, dtos_1.MoveDto]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "move", null);
__decorate([
    (0, common_1.Post)(':id/takeback'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GamesController.prototype, "takeback", null);
exports.GamesController = GamesController = __decorate([
    (0, common_1.Controller)('games'),
    __metadata("design:paramtypes", [games_service_1.GamesService, auth_service_1.AuthService])
], GamesController);
