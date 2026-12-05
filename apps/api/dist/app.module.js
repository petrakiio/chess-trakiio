"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const prisma_module_1 = require("./prisma/prisma.module");
const auth_module_1 = require("./auth/auth.module");
const games_module_1 = require("./games/games.module");
const stockfish_module_1 = require("./stockfish/stockfish.module");
const courses_module_1 = require("./courses/courses.module");
const profiles_module_1 = require("./profiles/profiles.module");
const social_module_1 = require("./social/social.module");
const core_1 = require("@nestjs/core");
const throttler_1 = require("@nestjs/throttler");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            prisma_module_1.PrismaModule,
            auth_module_1.AuthModule,
            stockfish_module_1.StockfishModule,
            games_module_1.GamesModule,
            courses_module_1.CoursesModule,
            profiles_module_1.ProfilesModule,
            social_module_1.SocialModule,
            throttler_1.ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
        ],
        providers: [{ provide: core_1.APP_GUARD, useClass: throttler_1.ThrottlerGuard }],
    })
], AppModule);
