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
exports.CoursesService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const courses = [
    {
        slug: 'pecas-e-movimentos',
        title: 'Peças e movimentos',
        level: 'Iniciante',
        lesson: 'Cada peça tem um padrão de movimento: torres percorrem linhas e colunas; bispos, diagonais; damas, ambos. Cavalos saltam em “L” e são a única peça que pode pular sobre outras. Peões avançam para frente, mas capturam na diagonal.',
        question: 'Qual peça pode saltar sobre outras peças?',
        options: ['Bispo', 'Cavalo', 'Torre'],
        answer: 1,
    },
    {
        slug: 'principios-de-abertura',
        title: 'Princípios de abertura',
        level: 'Iniciante',
        lesson: 'Na abertura, lute pelo centro, desenvolva cavalos e bispos e coloque o rei em segurança. Evite mover a mesma peça repetidamente sem motivo e não traga a dama cedo para perseguir peões.',
        question: 'Qual é um objetivo importante da abertura?',
        options: ['Mover a dama várias vezes', 'Controlar o centro e desenvolver peças', 'Capturar qualquer peão disponível'],
        answer: 1,
    },
    {
        slug: 'seguranca-do-rei',
        title: 'Segurança do rei',
        level: 'Iniciante',
        lesson: 'O roque normalmente aproxima o rei de um canto e conecta as torres. Ele só é legal se rei e torre envolvidos não tiverem se movido, as casas necessárias estiverem vazias e o rei não atravessar nem terminar em xeque.',
        question: 'O rei pode rocar se estiver em xeque?',
        options: ['Sim, sempre', 'Não', 'Sim, apenas no roque grande'],
        answer: 1,
    },
    {
        slug: 'taticas-forcantes',
        title: 'Táticas: xeques e capturas',
        level: 'Intermediário',
        lesson: 'Antes de escolher um lance, procure xeques, capturas e ameaças. Um garfo ataca duas ou mais peças ao mesmo tempo; uma cravada limita o movimento de uma peça porque exporia uma peça mais valiosa atrás dela.',
        question: 'O que caracteriza um garfo?',
        options: ['Atacar duas ou mais peças simultaneamente', 'Proteger uma peça com um peão', 'Trocar damas'],
        answer: 0,
    },
];
let CoursesService = class CoursesService {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async list(userId) {
        const progress = await this.prisma.trainingSession.findMany({
            where: { userId, category: { startsWith: 'course:' }, completed: true },
            select: { category: true },
        });
        const completed = new Set(progress.map((entry) => entry.category.slice('course:'.length)));
        return courses.map(({ answer: _answer, ...course }) => ({
            ...course,
            completed: completed.has(course.slug),
        }));
    }
    get(slug) {
        const course = courses.find((item) => item.slug === slug);
        if (!course)
            throw new common_1.NotFoundException('Aula não encontrada');
        const { answer: _answer, ...publicCourse } = course;
        return { ...publicCourse, questionIndex: course.options.map((_, index) => index) };
    }
    async answer(userId, slug, answer) {
        const course = courses.find((item) => item.slug === slug);
        if (!course)
            throw new common_1.NotFoundException('Aula não encontrada');
        const correct = answer === course.answer;
        await this.prisma.trainingSession.create({
            data: {
                userId,
                category: `course:${slug}`,
                accuracy: correct ? 1 : 0,
                completed: correct,
            },
        });
        return {
            correct,
            completed: correct,
            feedback: correct
                ? 'Resposta correta. Aula concluída!'
                : 'Ainda não. Revise o conteúdo e tente novamente.',
        };
    }
};
exports.CoursesService = CoursesService;
exports.CoursesService = CoursesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], CoursesService);
