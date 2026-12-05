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
exports.CoursesController = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const auth_service_1 = require("../auth/auth.service");
const courses_service_1 = require("./courses.service");
class CourseAnswerDto {
    answer;
}
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(10),
    __metadata("design:type", Number)
], CourseAnswerDto.prototype, "answer", void 0);
let CoursesController = class CoursesController {
    courses;
    auth;
    constructor(courses, auth) {
        this.courses = courses;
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
    async list(headers) {
        return this.courses.list(await this.userId(headers));
    }
    async get(headers, slug) {
        await this.userId(headers);
        return this.courses.get(slug);
    }
    async answer(headers, slug, dto) {
        return this.courses.answer(await this.userId(headers), slug, dto.answer);
    }
};
exports.CoursesController = CoursesController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Headers)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CoursesController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':slug'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('slug')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], CoursesController.prototype, "get", null);
__decorate([
    (0, common_1.Post)(':slug/answer'),
    __param(0, (0, common_1.Headers)()),
    __param(1, (0, common_1.Param)('slug')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, CourseAnswerDto]),
    __metadata("design:returntype", Promise)
], CoursesController.prototype, "answer", null);
exports.CoursesController = CoursesController = __decorate([
    (0, common_1.Controller)('courses'),
    __metadata("design:paramtypes", [courses_service_1.CoursesService, auth_service_1.AuthService])
], CoursesController);
