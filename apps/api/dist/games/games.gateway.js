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
var GamesGateway_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GamesGateway = void 0;
const websockets_1 = require("@nestjs/websockets");
const common_1 = require("@nestjs/common");
const socket_io_1 = require("socket.io");
const auth_service_1 = require("../auth/auth.service");
const games_service_1 = require("./games.service");
const presence_service_1 = require("../social/presence.service");
const social_service_1 = require("../social/social.service");
let GamesGateway = GamesGateway_1 = class GamesGateway {
    auth;
    games;
    presence;
    social;
    logger = new common_1.Logger(GamesGateway_1.name);
    constructor(auth, games, presence, social) {
        this.auth = auth;
        this.games = games;
        this.presence = presence;
        this.social = social;
    }
    server;
    async handleConnection(socket) {
        const token = socket.handshake.auth?.token;
        if (typeof token !== 'string') {
            socket.disconnect(true);
            return;
        }
        try {
            const payload = await this.auth.verifyAccess(token);
            if (typeof payload.sub !== 'string') {
                socket.disconnect(true);
                return;
            }
            socket.data.userId = payload.sub;
            socket.join(`user:${payload.sub}`);
            this.presence.connect(payload.sub);
            void this.broadcastPresence(payload.sub, true).catch((error) => {
                this.logger.error('Failed to broadcast player presence', error instanceof Error ? error.stack : String(error));
            });
        }
        catch {
            socket.disconnect(true);
        }
    }
    async handleDisconnect(socket) {
        const userId = socket.data.userId;
        if (!userId)
            return;
        this.presence.disconnect(userId);
        if (!this.presence.online(userId)) {
            void this.broadcastPresence(userId, false).catch((error) => {
                this.logger.error('Failed to broadcast player presence', error instanceof Error ? error.stack : String(error));
            });
        }
    }
    async join(socket, payload) {
        const userId = socket.data.userId;
        if (!userId || typeof payload?.gameId !== 'string') {
            socket.emit('game.error', { message: 'Acesso inválido à partida' });
            return;
        }
        await this.games.findOne(payload.gameId, userId);
        socket.join(`game:${payload.gameId}`);
        socket.emit('game.joined', { gameId: payload.gameId });
    }
    chat(socket, payload) {
        if (!payload || typeof payload.gameId !== 'string' || typeof payload.text !== 'string'
            || !socket.rooms.has(`game:${payload.gameId}`)) {
            socket.emit('game.error', { message: 'Você não está nesta sala de partida' });
            return;
        }
        const text = payload.text.slice(0, 500);
        this.server.to(`game:${payload.gameId}`).emit('chat.message', { text });
    }
    async broadcastPresence(userId, online) {
        const friendIds = await this.social.friendIds(userId);
        if (friendIds.length) {
            this.server.to(friendIds.map((friendId) => `user:${friendId}`))
                .emit('presence.changed', { userId, online });
        }
    }
};
exports.GamesGateway = GamesGateway;
__decorate([
    (0, websockets_1.WebSocketServer)(),
    __metadata("design:type", socket_io_1.Server)
], GamesGateway.prototype, "server", void 0);
__decorate([
    (0, websockets_1.SubscribeMessage)('game.join'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [socket_io_1.Socket, Object]),
    __metadata("design:returntype", Promise)
], GamesGateway.prototype, "join", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('chat.send'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [socket_io_1.Socket, Object]),
    __metadata("design:returntype", void 0)
], GamesGateway.prototype, "chat", null);
exports.GamesGateway = GamesGateway = GamesGateway_1 = __decorate([
    (0, websockets_1.WebSocketGateway)({ cors: { origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173' } }),
    __metadata("design:paramtypes", [auth_service_1.AuthService,
        games_service_1.GamesService,
        presence_service_1.PresenceService,
        social_service_1.SocialService])
], GamesGateway);
