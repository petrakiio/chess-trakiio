"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const argon2 = __importStar(require("argon2"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const crypto_1 = require("crypto");
const prisma_service_1 = require("../prisma/prisma.service");
let AuthService = class AuthService {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async register(dto) {
        if (await this.prisma.user.findFirst({ where: { OR: [{ email: dto.email }, { username: dto.username }] } })) {
            throw new common_1.ConflictException('Email ou nome de usuário já está em uso');
        }
        const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
        const user = await this.prisma.user.create({
            data: {
                email: dto.email.toLowerCase(),
                username: dto.username,
                passwordHash,
                profile: { create: {} },
            },
        });
        return this.issueSession(user.id);
    }
    async login(dto) {
        const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
        if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
            throw new common_1.UnauthorizedException('Credenciais inválidas');
        }
        return this.issueSession(user.id);
    }
    async issueSession(userId) {
        const access = jsonwebtoken_1.default.sign({ sub: userId }, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret', { expiresIn: '15m' });
        const rawRefresh = (0, crypto_1.randomBytes)(48).toString('base64url');
        const tokenHash = (0, crypto_1.createHash)('sha256').update(rawRefresh).digest('hex');
        await this.prisma.userSession.create({
            data: {
                userId,
                tokenHash,
                expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            },
        });
        return { accessToken: access, refreshToken: rawRefresh };
    }
    verifyAccess(token) {
        try {
            return jsonwebtoken_1.default.verify(token, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret');
        }
        catch {
            throw new common_1.UnauthorizedException();
        }
    }
    async revokeRefresh(refreshToken) {
        const tokenHash = (0, crypto_1.createHash)('sha256').update(refreshToken).digest('hex');
        const session = await this.prisma.userSession.findUnique({ where: { tokenHash } });
        if (!session || session.revokedAt || session.expiresAt <= new Date()) {
            if (session)
                await this.revokeSessionFamily(session.userId);
            throw new common_1.UnauthorizedException('Refresh token inválido ou reutilizado');
        }
        await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    }
    async rotateRefresh(refreshToken) {
        const tokenHash = (0, crypto_1.createHash)('sha256').update(refreshToken).digest('hex');
        const session = await this.prisma.userSession.findUnique({ where: { tokenHash } });
        if (!session || session.revokedAt || session.expiresAt <= new Date()) {
            if (session)
                await this.revokeSessionFamily(session.userId);
            throw new common_1.UnauthorizedException('Refresh token inválido ou reutilizado');
        }
        await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
        return this.issueSession(session.userId);
    }
    async revokeSessionFamily(userId) {
        await this.prisma.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuthService);
