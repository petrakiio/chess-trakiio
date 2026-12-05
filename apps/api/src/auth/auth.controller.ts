import {
  Body,
  Controller,
  Post,
  Headers,
  BadRequestException,
  Get,
  Delete,
  Param,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  ForgotPasswordDto,
  GoogleCredentialDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dtos';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private async userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    return payload.sub;
  }

  private refreshToken(cookieHeader?: string) {
    const token = cookieHeader?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('chess_refresh='))
      ?.slice('chess_refresh='.length);
    if (!token) throw new UnauthorizedException('Sessão expirada');
    return token;
  }

  private setRefreshCookie(response: Response, token: string) {
    response.cookie('chess_refresh', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }

  private googleNonce(cookieHeader?: string) {
    const nonce = cookieHeader?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('chess_google_nonce='))
      ?.slice('chess_google_nonce='.length);
    if (!nonce) throw new UnauthorizedException('Reinicie o login Google e tente novamente.');
    return nonce;
  }

  @Get('google/nonce')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  googleNonceChallenge(@Res({ passthrough: true }) response: Response) {
    const nonce = randomBytes(32).toString('base64url');
    response.cookie('chess_google_nonce', nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/auth/google',
      maxAge: 5 * 60 * 1000,
    });
    return { nonce };
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) response: Response) {
    const session = await this.auth.register(dto);
    if (!('refreshToken' in session)) return session;
    this.setRefreshCookie(response, session.refreshToken);
    return { accessToken: session.accessToken };
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const session = await this.auth.login(dto);
    this.setRefreshCookie(response, session.refreshToken);
    return { accessToken: session.accessToken };
  }

  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async loginWithGoogle(
    @Body() dto: GoogleCredentialDto,
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const nonce = this.googleNonce(cookieHeader);
    try {
      const session = await this.auth.loginWithGoogle(dto.credential, nonce);
      this.setRefreshCookie(response, session.refreshToken);
      return { accessToken: session.accessToken };
    } finally {
      response.clearCookie('chess_google_nonce', { path: '/api/auth/google' });
    }
  }

  @Post('google/link')
  async linkGoogle(
    @Headers() headers: Record<string, string | undefined>,
    @Body() dto: GoogleCredentialDto,
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const nonce = this.googleNonce(cookieHeader);
    try {
      return await this.auth.linkGoogle(await this.userId(headers), dto.credential, nonce);
    } finally {
      response.clearCookie('chess_google_nonce', { path: '/api/auth/google' });
    }
  }

  @Delete('google/link')
  async unlinkGoogle(@Headers() headers: Record<string, string | undefined>) {
    return this.auth.unlinkGoogle(await this.userId(headers));
  }

  @Post('refresh')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async refresh(
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.auth.rotateRefresh(this.refreshToken(cookieHeader));
    this.setRefreshCookie(response, session.refreshToken);
    return { accessToken: session.accessToken };
  }

  @Post('logout')
  async logout(
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      await this.auth.revokeRefresh(this.refreshToken(cookieHeader));
    } finally {
      response.clearCookie('chess_refresh', { path: '/api/auth' });
    }
    return { loggedOut: true };
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.requestPasswordReset(dto.email);
  }

  @Post('resend-verification')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  resendVerification(@Body() dto: ForgotPasswordDto) {
    return this.auth.resendVerificationEmail(dto.email);
  }

  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @Post('verify-email')
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Get('me')
  async me(@Headers() headers: Record<string, string | undefined>) {
    return this.auth.currentUser(await this.userId(headers));
  }

  @Get('sessions')
  async sessions(@Headers() headers: Record<string, string | undefined>) {
    return this.auth.listSessions(await this.userId(headers));
  }

  @Delete('sessions/:id')
  async revokeSession(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') sessionId: string,
  ) {
    return this.auth.revokeSession(await this.userId(headers), sessionId);
  }
}
