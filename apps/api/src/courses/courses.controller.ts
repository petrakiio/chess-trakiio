import { Body, Controller, Get, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';
import { AuthService } from '../auth/auth.service';
import { CoursesService } from './courses.service';

class CourseAnswerDto {
  @IsInt()
  @Min(0)
  @Max(10)
  answer!: number;
}

@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService, private readonly auth: AuthService) {}

  private async userId(headers: Record<string, string | undefined>) {
    const authorization = headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    return payload.sub;
  }

  @Get()
  async list(@Headers() headers: Record<string, string | undefined>) {
    return this.courses.list(await this.userId(headers));
  }

  @Get(':slug')
  async get(@Headers() headers: Record<string, string | undefined>, @Param('slug') slug: string) {
    await this.userId(headers);
    return this.courses.get(slug);
  }

  @Post(':slug/answer')
  async answer(
    @Headers() headers: Record<string, string | undefined>,
    @Param('slug') slug: string,
    @Body() dto: CourseAnswerDto,
  ) {
    return this.courses.answer(await this.userId(headers), slug, dto.answer);
  }
}
