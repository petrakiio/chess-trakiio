"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const helmet_1 = __importDefault(require("helmet"));
const express_1 = require("express");
const node_path_1 = require("node:path");
const app_module_1 = require("./app.module");
async function bootstrap() {
    if (process.env.NODE_ENV === 'production' && (process.env.JWT_ACCESS_SECRET?.length ?? 0) < 32) {
        throw new Error('JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres em produção');
    }
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    app.use('/uploads', (0, express_1.static)((0, node_path_1.join)(process.cwd(), 'uploads'), { index: false, maxAge: '1d' }));
    app.setGlobalPrefix('api');
    app.enableCors({
        origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
        credentials: true,
    });
    app.use((0, helmet_1.default)({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
    app.useGlobalPipes(new common_1.ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(Number(process.env.PORT ?? 3001));
}
bootstrap();
