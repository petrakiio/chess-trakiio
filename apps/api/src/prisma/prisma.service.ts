import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL não foi configurada');
    const configuredLimit = Number(process.env.DB_CONNECTION_LIMIT ?? 1);
    if (!Number.isInteger(configuredLimit) || configuredLimit < 1 || configuredLimit > 100) {
      throw new Error('DB_CONNECTION_LIMIT deve ser um inteiro entre 1 e 100');
    }
    const url = new URL(databaseUrl);
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', String(configuredLimit));
    }
    const urlWithPoolLimit = url.toString();
    super({ datasources: { db: { url: urlWithPoolLimit } } });
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
