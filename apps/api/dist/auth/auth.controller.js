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
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const throttler_1 = require("@nestjs/throttler");
const auth_service_1 = require("./auth.service");
const dtos_1 = require("./dtos");
let AuthController = class AuthController {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async userId(headers) {
        const authorization = headers.authorization;
        if (!authorization?.startsWith('Bearer '))
            throw new common_1.UnauthorizedException();
        const payload = await this.auth.verifyAccess(authorization.slice(7));
        if (typeof payload.sub !== 'string')
            throw new common_1.UnauthorizedException();
        return payload.sub;
    }
    refreshToken(cookieHeader) {
        const token = cookieHeader?.split(';')
            .map((part) => part.trim())
            .find((part) => part.startsWith('chess_refresh='))
            ?.slice('chess_refresh='.length);
        if (!token)
            throw new common_1.UnauthorizedException('Sessão expirada');
        return token;
    }
    setRefreshCookie(response, token) {
        response.cookie('chess_refresh', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            path: '/api/auth',
            maxAge: 30 * 24 * 60 * 60 * 1000,
        });
    }
    googleNonce(cookieHeader) {
        const nonce = cookieHeader?.split(';')
            .map((part) => part.trim())
            .find((part) => part.startsWith('chess_google_nonce='))
            ?.slice('chess_google_nonce='.length);
        if (!nonce)
            throw new common_1.UnauthorizedException('Reinicie o login Google e tente novamente.');
        return nonce;
    }
    googleNonceChallenge(response) {
        const nonce = (0, node_crypto_1.randomBytes)(32).toString('base64url');
        response.cookie('chess_google_nonce', nonce, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            path: '/api/auth/google',
            maxAge: 5 * 60 * 1000,
        });
        return { nonce };
    }
    async register(dto, response) {
        const session = await this.auth.register(dto);
        if (!('refreshToken' in session))
            return session;
        this.setRefreshCookie(response, session.refreshToken);
        return { accessToken: session.accessToken };
    }
    async login(dto, response) {
        const session = await this.auth.login(dto);
        this.setRefreshCookie(response, session.refreshToken);
        return { accessToken: session.accessToken };
    }
    async loginWithGoogle(dto, cookieHeader, response) {
        const nonce = this.googleNonce(cookieHeader);
        try {
            const session = await this.auth.loginWithGoogle(dto.credential, nonce);
            this.setRefreshCookie(response, session.refreshToken);
            return { accessToken: session.accessToken };
        }
        finally {
            response.clearCookie('chess_google_nonce', { path: '/api/auth/google' });
        }
    }
    async linkGoogle(headers, dto, cookieHeader, response) {
        const nonce = this.googleNonce(cookieHeader);
        try {
            return await this.auth.linkGoogle(await this.userId(headers), dto.credential, nonce);
        }
        finally {
            response.clearCookie('chess_google_nonce', { path: '/api/auth/google' });
        }
    }
    async unlinkGoogle(headers) {
        return this.auth.unlinkGoogle(await this.userId(headers));
    }
    async refresh(cookieHeader, response) {
        const session = await this.auth.rotateRefresh(this.refreshToken(cookieHeader));
        this.setRefreshCookie(response, session.refreshToken);
        return { accessToken: session.accessToken };
    }
    async logout(cookieHeader, response) {
        try {
            await this.auth.revokeRefresh(this.refreshToken(cookieHeader));
        }
        finally {
            response.clearCookie('chess_refresh', { path: '/api/auth' });
        }
        return { loggedOut: true };
    }
    forgotPassword(dto) {
        return this.auth.requestPasswordReset(dto.email);
    }
    resendVerification(dto) {
        return this.auth.resendVerificationEmail(dto.email);
    }
    resetPassword(dto) {
        return this.auth.resetPassword(dto);
    }
    verifyEmail(dto) {
        return this.auth.verifyEmail(dto.token);
    }
    async me(headers) {
        return this.auth.currentUser(await this.userId(headers));
    }
    async sessions(headers) {
        return this.auth.listSessions(await this.userId(headers));
    }
    async revokeSession(headers, sessionId) {
        return this.auth.revokeSession(await this.userId(headers), sessionId);
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, common_1.Get)('google/nonce'),
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60000 } }),
    __param(0, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "googleNonceChallenge", null);
__decorate([
    (0, common_1.Post)('register'),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.RegisterDto, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "register", null);
__decorate([
    (0, common_1.Post)('login'),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.LoginDto, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, common_1.Post)('google'),
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60000 } }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Headers)('cookie')),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.GoogleCredentialDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "loginWithGoogle", null);
__decorate([
    (0, common_1.Post)('google/link'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Headers)('cookie')),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, dtos_1.GoogleCredentialDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "linkGoogle", null);
__decorate([
    (0, common_1.Delete)('google/link'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "unlinkGoogle", null);
__decorate([
    (0, common_1.Post)('refresh'),
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60000 } }),
    __param(0, (0, common_1.Headers)('cookie')),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "refresh", null);
__decorate([
    (0, common_1.Post)('logout'),
    __param(0, (0, common_1.Headers)('cookie')),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
__decorate([
    (0, common_1.Post)('forgot-password'),
    (0, throttler_1.Throttle)({ default: { limit: 3, ttl: 60000 } }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.ForgotPasswordDto]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "forgotPassword", null);
__decorate([
    (0, common_1.Post)('resend-verification'),
    (0, throttler_1.Throttle)({ default: { limit: 3, ttl: 60000 } }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.ForgotPasswordDto]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "resendVerification", null);
__decorate([
    (0, common_1.Post)('reset-password'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.ResetPasswordDto]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "resetPassword", null);
__decorate([
    (0, common_1.Post)('verify-email'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [dtos_1.VerifyEmailDto]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "verifyEmail", null);
__decorate([
    (0, common_1.Get)('me'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "me", null);
__decorate([
    (0, common_1.Get)('sessions'),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "sessions", null);
__decorate([
    (0, common_1.Delete)('sessions/:id'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "revokeSession", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)('auth'),
    __metadata("design:paramtypes", [auth_service_1.AuthService])
], AuthController);
