import { Body, Controller, Post, Headers, BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './dtos';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('refresh')
  refresh(@Headers('x-refresh-token') refreshToken: string) {
    if (!refreshToken) throw new BadRequestException('Refresh token ausente');
    return this.auth.rotateRefresh(refreshToken);
  }

  @Post('logout')
  logout(@Headers('x-refresh-token') refreshToken: string) {
    if (!refreshToken) throw new Error('Refresh token ausente');
    return this.auth.revokeRefresh(refreshToken);
  }
}
