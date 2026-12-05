import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'crypto';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto, ResetPasswordDto } from './dtos';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async register(dto: RegisterDto) {
    if (await this.prisma.user.findFirst({ where: { OR: [{ email: dto.email }, { username: dto.username }] } })) {
      throw new ConflictException('Email ou nome de usuário já está em uso');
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

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    if (this.mailIsConfigured() && !user.emailVerified) {
      throw new UnauthorizedException('Confirme seu email antes de entrar');
    }
    return this.issueSession(user.id);
  }

  async requestPasswordReset(email: string) {
    this.requireMailer();
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user) {
      const token = randomBytes(32).toString('base64url');
      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: this.hashToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      await this.sendEmail(
        user.email,
        'Redefinição de senha ChessTrakiio',
        `Redefina sua senha neste link: ${this.publicUrl()}/reset-password?token=${token}\nO link expira em uma hora.`,
      );
    }
    return { accepted: true };
  }

  async resendVerificationEmail(email: string) {
    this.requireMailer();
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user && !user.emailVerified) await this.sendVerificationEmail(user.id, user.email);
    return { accepted: true };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashToken(dto.token);
    const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new UnauthorizedException('Token de redefinição inválido ou expirado');
    }
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!consumed.count) throw new UnauthorizedException('Token de redefinição já utilizado');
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

  async verifyEmail(token: string) {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: this.hashToken(token) },
    });
    if (!record || record.expiresAt <= new Date()) {
      throw new UnauthorizedException('Link de verificação inválido ou expirado');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { emailVerified: true } }),
      this.prisma.emailVerificationToken.delete({ where: { id: record.id } }),
    ]);
    return { verified: true };
  }

  async issueSession(userId: string) {
    const rawRefresh = randomBytes(48).toString('base64url');
    const tokenHash = createHash('sha256').update(rawRefresh).digest('hex');
    const session = await this.prisma.userSession.create({
      data: {
        userId,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    const access = jwt.sign(
      { sub: userId, sid: session.id },
      process.env.JWT_ACCESS_SECRET ?? 'development-access-secret',
      { expiresIn: '15m' },
    );
    return { accessToken: access, refreshToken: rawRefresh };
  }

  async verifyAccess(token: string) {
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(
        token,
        process.env.JWT_ACCESS_SECRET ?? 'development-access-secret',
      ) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException();
    }
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      throw new UnauthorizedException();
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
    if (!session) throw new UnauthorizedException('Sessão revogada ou expirada');
    return payload;
  }

  async revokeRefresh(refreshToken: string) {
    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const session = await this.prisma.userSession.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      if (session) await this.revokeSessionFamily(session.userId);
      throw new UnauthorizedException('Refresh token inválido ou reutilizado');
    }
    await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  }

  async rotateRefresh(refreshToken: string) {
    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const session = await this.prisma.userSession.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      if (session) await this.revokeSessionFamily(session.userId);
      throw new UnauthorizedException('Refresh token inválido ou reutilizado');
    }
    const consumed = await this.prisma.userSession.updateMany({
      where: { id: session.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (!consumed.count) {
      await this.revokeSessionFamily(session.userId);
      throw new UnauthorizedException('Refresh token reutilizado');
    }
    return this.issueSession(session.userId);
  }

  async currentUser(userId: string) {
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
    if (!user) throw new UnauthorizedException();
    return user;
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    const result = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new UnauthorizedException('Sessão não encontrada');
    return { revoked: true };
  }

  private async revokeSessionFamily(userId: string) {
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private mailIsConfigured() {
    return Boolean(process.env.MAIL_HOST && process.env.MAIL_FROM && process.env.PUBLIC_APP_URL);
  }

  private requireMailer() {
    if (!this.mailIsConfigured()) {
      throw new ServiceUnavailableException('Recuperação por email não configurada: defina MAIL_HOST, MAIL_FROM e PUBLIC_APP_URL');
    }
  }

  private publicUrl() {
    this.requireMailer();
    return process.env.PUBLIC_APP_URL!.replace(/\/$/, '');
  }

  private async sendVerificationEmail(userId: string, email: string) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.emailVerificationToken.create({
      data: {
        userId,
        tokenHash: this.hashToken(token),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await this.sendEmail(
      email,
      'Verifique seu email ChessTrakiio',
      `Verifique seu email neste link: ${this.publicUrl()}/verify-email?token=${token}\nO link expira em 24 horas.`,
    );
  }

  private async sendEmail(to: string, subject: string, text: string) {
    this.requireMailer();
    const port = Number(process.env.MAIL_PORT ?? 587);
    const transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port,
      secure: port === 465,
      auth: process.env.MAIL_USER
        ? { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD }
        : undefined,
    });
    await transporter.sendMail({ from: process.env.MAIL_FROM, to, subject, text });
  }
}
