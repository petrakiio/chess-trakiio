import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dtos';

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
    return this.issueSession(user.id);
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    return this.issueSession(user.id);
  }

  async issueSession(userId: string) {
    const access = jwt.sign({ sub: userId }, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret', { expiresIn: '15m' });
    const rawRefresh = randomBytes(48).toString('base64url');
    const tokenHash = createHash('sha256').update(rawRefresh).digest('hex');
    await this.prisma.userSession.create({
      data: {
        userId,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    return { accessToken: access, refreshToken: rawRefresh };
  }

  verifyAccess(token: string) {
    try {
      return jwt.verify(token, process.env.JWT_ACCESS_SECRET ?? 'development-access-secret') as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException();
    }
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
    await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    return this.issueSession(session.userId);
  }

  private async revokeSessionFamily(userId: string) {
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
