import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'crypto';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto, ResetPasswordDto } from './dtos';

@Injectable()
export class AuthService {
  private readonly googleClient = new OAuth2Client();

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

  async loginWithGoogle(credential: string, nonce: string) {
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
    if (provider) return this.issueSession(provider.userId);

    const existingUser = await this.prisma.user.findUnique({
      where: { email: identity.email },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictException('Entre na sua conta e vincule o Google nas configurações de conta.');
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
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const linkedProvider = await this.prisma.userProvider.findUnique({
          where: {
            provider_providerAccountId: {
              provider: 'GOOGLE',
              providerAccountId: identity.subject,
            },
          },
          select: { userId: true },
        });
        if (linkedProvider) return this.issueSession(linkedProvider.userId);
        throw new ConflictException('Email ou nome de usuário já está em uso');
      }
      throw error;
    }
  }

  async linkGoogle(userId: string, credential: string, nonce: string) {
    const identity = await this.verifyGoogleIdentity(credential, nonce);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) throw new UnauthorizedException();
    if (user.email.toLowerCase() !== identity.email) {
      throw new ForbiddenException('O email Google precisa corresponder ao email desta conta.');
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
      throw new ConflictException('Esta conta Google já está vinculada a outro usuário.');
    }
    if (userProvider && userProvider.providerAccountId !== identity.subject) {
      throw new ConflictException('Outra conta Google já está vinculada a este usuário.');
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

  async unlinkGoogle(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, providers: { select: { provider: true } } },
    });
    if (!user) throw new UnauthorizedException();
    const hasGoogle = user.providers.some(({ provider }) => provider === 'GOOGLE');
    if (!hasGoogle) throw new NotFoundException('Nenhuma conta Google vinculada');
    if (!user.passwordHash && user.providers.length === 1) {
      throw new BadRequestException('Defina uma senha ou vincule outro provedor antes de remover o Google.');
    }
    await this.prisma.userProvider.deleteMany({ where: { userId, provider: 'GOOGLE' } });
    return { unlinked: true };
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

  private async verifyGoogleIdentity(credential: string, expectedNonce: string) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      throw new ServiceUnavailableException('Login Google não configurado: defina GOOGLE_CLIENT_ID.');
    }

    let payload: {
      sub: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
      nonce?: string;
    } | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Credencial Google inválida ou expirada.');
    }
    if (!payload?.sub || !payload.email || payload.email_verified !== true || payload.nonce !== expectedNonce) {
      throw new UnauthorizedException('A conta Google precisa ter um email verificado.');
    }

    let picture: string | undefined;
    if (payload.picture) {
      try {
        if (new URL(payload.picture).protocol === 'https:') picture = payload.picture;
      } catch {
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

  private async availableUsername(source: string) {
    const sanitized = source.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
    const base = sanitized.length >= 3 ? sanitized : 'player';
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const suffix = attempt === 0 ? '' : randomBytes(2).toString('hex');
      const username = `${base.slice(0, 20 - suffix.length)}${suffix}`;
      const existing = await this.prisma.user.findUnique({
        where: { username },
        select: { id: true },
      });
      if (!existing) return username;
    }
    throw new ConflictException('Não foi possível gerar um nome de usuário único.');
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
