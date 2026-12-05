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
const nodemailer_1 = __importDefault(require("nodemailer"));
const google_auth_library_1 = require("google-auth-library");
const client_1 = require("@prisma/client");
const prisma_service_1 = require("../prisma/prisma.service");
let AuthService = class AuthService {
    prisma;
    googleClient = new google_auth_library_1.OAuth2Client();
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
        if (this.mailIsConfigured()) {
            await this.sendVerificationEmail(user.id, user.email);
            return { verificationRequired: true };
        }
        return this.issueSession(user.id);
    }
    async login(dto) {
        const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
        if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) {
            throw new common_1.UnauthorizedException('Credenciais inválidas');
        }
        if (this.mailIsConfigured() && !user.emailVerified) {
            throw new common_1.UnauthorizedException('Confirme seu email antes de entrar');
        }
        return this.issueSession(user.id);
    }
    async loginWithGoogle(credential, nonce) {
        const identity = await this.verifyGoogleIdentity(credential, nonce);
        const provider = await this.prisma.userProvider.findUnique({
            where: {
                provider_providerAccountId: {
                    provider: 'GOOGLE',
                    providerAccountId: identity.subject,
                },
            },
            select: { userId: true },
        });
        if (provider)
            return this.issueSession(provider.userId);
        const existingUser = await this.prisma.user.findUnique({
            where: { email: identity.email },
            select: { id: true },
        });
        if (existingUser) {
            throw new common_1.ConflictException('Entre na sua conta e vincule o Google nas configurações de conta.');
        }
        const username = await this.availableUsername(identity.name ?? identity.email.split('@')[0]);
        try {
            const user = await this.prisma.user.create({
                data: {
                    email: identity.email,
                    username,
                    emailVerified: true,
                    profile: {
                        create: {
                            displayName: identity.name,
                            avatarUrl: identity.picture,
                        },
                    },
                    providers: {
                        create: {
                            provider: 'GOOGLE',
                            providerAccountId: identity.subject,
                            email: identity.email,
                        },
                    },
                },
                select: { id: true },
            });
            return this.issueSession(user.id);
        }
        catch (error) {
            if (error instanceof client_1.Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                const linkedProvider = await this.prisma.userProvider.findUnique({
                    where: {
                        provider_providerAccountId: {
                            provider: 'GOOGLE',
                            providerAccountId: identity.subject,
                        },
                    },
                    select: { userId: true },
                });
                if (linkedProvider)
                    return this.issueSession(linkedProvider.userId);
                throw new common_1.ConflictException('Email ou nome de usuário já está em uso');
            }
            throw error;
        }
    }
    async linkGoogle(userId, credential, nonce) {
        const identity = await this.verifyGoogleIdentity(credential, nonce);
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, email: true },
        });
        if (!user)
            throw new common_1.UnauthorizedException();
        if (user.email.toLowerCase() !== identity.email) {
            throw new common_1.ForbiddenException('O email Google precisa corresponder ao email desta conta.');
        }
        const [accountOwner, userProvider] = await Promise.all([
            this.prisma.userProvider.findUnique({
                where: {
                    provider_providerAccountId: {
                        provider: 'GOOGLE',
                        providerAccountId: identity.subject,
                    },
                },
                select: { userId: true },
            }),
            this.prisma.userProvider.findUnique({
                where: { userId_provider: { userId, provider: 'GOOGLE' } },
                select: { providerAccountId: true },
            }),
        ]);
        if (accountOwner && accountOwner.userId !== userId) {
            throw new common_1.ConflictException('Esta conta Google já está vinculada a outro usuário.');
        }
        if (userProvider && userProvider.providerAccountId !== identity.subject) {
            throw new common_1.ConflictException('Outra conta Google já está vinculada a este usuário.');
        }
        await this.prisma.userProvider.upsert({
            where: { userId_provider: { userId, provider: 'GOOGLE' } },
            create: {
                userId,
                provider: 'GOOGLE',
                providerAccountId: identity.subject,
                email: identity.email,
            },
            update: { email: identity.email },
        });
        return { linked: true };
    }
    async unlinkGoogle(userId) {
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { passwordHash: true, providers: { select: { provider: true } } },
        });
        if (!user)
            throw new common_1.UnauthorizedException();
        const hasGoogle = user.providers.some(({ provider }) => provider === 'GOOGLE');
        if (!hasGoogle)
            throw new common_1.NotFoundException('Nenhuma conta Google vinculada');
        if (!user.passwordHash && user.providers.length === 1) {
            throw new common_1.BadRequestException('Defina uma senha ou vincule outro provedor antes de remover o Google.');
        }
        await this.prisma.userProvider.deleteMany({ where: { userId, provider: 'GOOGLE' } });
        return { unlinked: true };
    }
    async requestPasswordReset(email) {
        this.requireMailer();
        const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
        if (user) {
            const token = (0, crypto_1.randomBytes)(32).toString('base64url');
            await this.prisma.passwordResetToken.create({
                data: {
                    userId: user.id,
                    tokenHash: this.hashToken(token),
                    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
                },
            });
            await this.sendEmail(user.email, 'Redefinição de senha ChessTrakiio', `Redefina sua senha neste link: ${this.publicUrl()}/reset-password?token=${token}\nO link expira em uma hora.`);
        }
        return { accepted: true };
    }
    async resendVerificationEmail(email) {
        this.requireMailer();
        const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
        if (user && !user.emailVerified)
            await this.sendVerificationEmail(user.id, user.email);
        return { accepted: true };
    }
    async resetPassword(dto) {
        const tokenHash = this.hashToken(dto.token);
        const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
        if (!record || record.usedAt || record.expiresAt <= new Date()) {
            throw new common_1.UnauthorizedException('Token de redefinição inválido ou expirado');
        }
        const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
        await this.prisma.$transaction(async (tx) => {
            const consumed = await tx.passwordResetToken.updateMany({
                where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
                data: { usedAt: new Date() },
            });
            if (!consumed.count)
                throw new common_1.UnauthorizedException('Token de redefinição já utilizado');
            await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
            await tx.userSession.updateMany({
                where: { userId: record.userId, revokedAt: null },
                data: { revokedAt: new Date() },
            });
            await tx.passwordResetToken.updateMany({
                where: { userId: record.userId, usedAt: null },
                data: { usedAt: new Date() },
            });
        });
        return { passwordReset: true };
    }
    async verifyEmail(token) {
        const record = await this.prisma.emailVerificationToken.findUnique({
            where: { tokenHash: this.hashToken(token) },
        });
        if (!record || record.expiresAt <= new Date()) {
            throw new common_1.UnauthorizedException('Link de verificação inválido ou expirado');
        }
        await this.prisma.$transaction([
            this.prisma.user.update({ where: { id: record.userId }, data: { emailVerified: true } }),
            this.prisma.emailVerificationToken.delete({ where: { id: record.id } }),
        ]);
        return { verified: true };
    }
    async issueSession(userId) {
        const rawRefresh = (0, crypto_1.randomBytes)(48).toString('base64url');
        const tokenHash = (0, crypto_1.createHash)('sha256').update(rawRefresh).digest('hex');
        const session = await this.prisma.userSession.create({
            data: {
                userId,
                tokenHash,
                expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            },
        });
        const access = jsonwebtoken_1.default.sign({ sub: userId, sid: session.id }, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret', { expiresIn: '15m' });
        return { accessToken: access, refreshToken: rawRefresh };
    }
    async verifyAccess(token) {
        let payload;
        try {
            payload = jsonwebtoken_1.default.verify(token, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret');
        }
        catch {
            throw new common_1.UnauthorizedException();
        }
        if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
            throw new common_1.UnauthorizedException();
        }
        const session = await this.prisma.userSession.findFirst({
            where: {
                id: payload.sid,
                userId: payload.sub,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            select: { id: true },
        });
        if (!session)
            throw new common_1.UnauthorizedException('Sessão revogada ou expirada');
        return payload;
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
        const consumed = await this.prisma.userSession.updateMany({
            where: { id: session.id, revokedAt: null, expiresAt: { gt: new Date() } },
            data: { revokedAt: new Date() },
        });
        if (!consumed.count) {
            await this.revokeSessionFamily(session.userId);
            throw new common_1.UnauthorizedException('Refresh token reutilizado');
        }
        return this.issueSession(session.userId);
    }
    async currentUser(userId) {
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                username: true,
                emailVerified: true,
                createdAt: true,
                profile: true,
            },
        });
        if (!user)
            throw new common_1.UnauthorizedException();
        return user;
    }
    async listSessions(userId) {
        return this.prisma.userSession.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
            select: { id: true, createdAt: true, expiresAt: true },
            orderBy: { createdAt: 'desc' },
        });
    }
    async revokeSession(userId, sessionId) {
        const result = await this.prisma.userSession.updateMany({
            where: { id: sessionId, userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
        if (!result.count)
            throw new common_1.UnauthorizedException('Sessão não encontrada');
        return { revoked: true };
    }
    async revokeSessionFamily(userId) {
        await this.prisma.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    }
    async verifyGoogleIdentity(credential, expectedNonce) {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            throw new common_1.ServiceUnavailableException('Login Google não configurado: defina GOOGLE_CLIENT_ID.');
        }
        let payload;
        try {
            const ticket = await this.googleClient.verifyIdToken({ idToken: credential, audience: clientId });
            payload = ticket.getPayload();
        }
        catch {
            throw new common_1.UnauthorizedException('Credencial Google inválida ou expirada.');
        }
        if (!payload?.sub || !payload.email || payload.email_verified !== true || payload.nonce !== expectedNonce) {
            throw new common_1.UnauthorizedException('A conta Google precisa ter um email verificado.');
        }
        let picture;
        if (payload.picture) {
            try {
                if (new URL(payload.picture).protocol === 'https:')
                    picture = payload.picture;
            }
            catch {
                picture = undefined;
            }
        }
        return {
            subject: payload.sub,
            email: payload.email.toLowerCase(),
            name: payload.name?.trim().slice(0, 40),
            picture,
        };
    }
    async availableUsername(source) {
        const sanitized = source.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
        const base = sanitized.length >= 3 ? sanitized : 'player';
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const suffix = attempt === 0 ? '' : (0, crypto_1.randomBytes)(2).toString('hex');
            const username = `${base.slice(0, 20 - suffix.length)}${suffix}`;
            const existing = await this.prisma.user.findUnique({
                where: { username },
                select: { id: true },
            });
            if (!existing)
                return username;
        }
        throw new common_1.ConflictException('Não foi possível gerar um nome de usuário único.');
    }
    hashToken(token) {
        return (0, crypto_1.createHash)('sha256').update(token).digest('hex');
    }
    mailIsConfigured() {
        return Boolean(process.env.MAIL_HOST && process.env.MAIL_FROM && process.env.PUBLIC_APP_URL);
    }
    requireMailer() {
        if (!this.mailIsConfigured()) {
            throw new common_1.ServiceUnavailableException('Recuperação por email não configurada: defina MAIL_HOST, MAIL_FROM e PUBLIC_APP_URL');
        }
    }
    publicUrl() {
        this.requireMailer();
        return process.env.PUBLIC_APP_URL.replace(/\/$/, '');
    }
    async sendVerificationEmail(userId, email) {
        const token = (0, crypto_1.randomBytes)(32).toString('base64url');
        await this.prisma.emailVerificationToken.create({
            data: {
                userId,
                tokenHash: this.hashToken(token),
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
        });
        await this.sendEmail(email, 'Verifique seu email ChessTrakiio', `Verifique seu email neste link: ${this.publicUrl()}/verify-email?token=${token}\nO link expira em 24 horas.`);
    }
    async sendEmail(to, subject, text) {
        this.requireMailer();
        const port = Number(process.env.MAIL_PORT ?? 587);
        const transporter = nodemailer_1.default.createTransport({
            host: process.env.MAIL_HOST,
            port,
            secure: port === 465,
            auth: process.env.MAIL_USER
                ? { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD }
                : undefined,
        });
        await transporter.sendMail({ from: process.env.MAIL_FROM, to, subject, text });
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuthService);
