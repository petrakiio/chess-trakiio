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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MoveDto = exports.TrainingAttemptDto = exports.CreateGameDto = void 0;
const class_validator_1 = require("class-validator");
class CreateGameDto {
    mode;
    timeMs;
    side;
    difficulty;
    trainerMode;
    trainerPlayerRating;
    trainerDetail;
    trainerHintFrequency;
    trainerShowEvaluation;
}
exports.CreateGameDto = CreateGameDto;
__decorate([
    (0, class_validator_1.IsIn)(['CLASSIC', 'RAPID', 'AI']),
    __metadata("design:type", String)
], CreateGameDto.prototype, "mode", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(28800000),
    __metadata("design:type", Number)
], CreateGameDto.prototype, "timeMs", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['white', 'black', 'random']),
    __metadata("design:type", String)
], CreateGameDto.prototype, "side", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(10),
    (0, class_validator_1.Max)(2800),
    __metadata("design:type", Number)
], CreateGameDto.prototype, "difficulty", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CreateGameDto.prototype, "trainerMode", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(100),
    (0, class_validator_1.Max)(2800),
    __metadata("design:type", Number)
], CreateGameDto.prototype, "trainerPlayerRating", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['BRIEF', 'STANDARD', 'DETAILED']),
    __metadata("design:type", String)
], CreateGameDto.prototype, "trainerDetail", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['RARE', 'OCCASIONAL', 'FREQUENT']),
    __metadata("design:type", String)
], CreateGameDto.prototype, "trainerHintFrequency", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CreateGameDto.prototype, "trainerShowEvaluation", void 0);
class TrainingAttemptDto {
    gameId;
    ply;
    moveUci;
    elapsedMs;
}
exports.TrainingAttemptDto = TrainingAttemptDto;
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], TrainingAttemptDto.prototype, "gameId", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(1000000),
    __metadata("design:type", Number)
], TrainingAttemptDto.prototype, "ply", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], TrainingAttemptDto.prototype, "moveUci", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(3600000),
    __metadata("design:type", Number)
], TrainingAttemptDto.prototype, "elapsedMs", void 0);
class MoveDto {
    from;
    to;
    promotion;
}
exports.MoveDto = MoveDto;
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], MoveDto.prototype, "from", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], MoveDto.prototype, "to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['q', 'r', 'b', 'n']),
    __metadata("design:type", String)
], MoveDto.prototype, "promotion", void 0);
