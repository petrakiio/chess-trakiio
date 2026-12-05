# ChessTrakiio

Plataforma web responsiva para jogar xadrez contra Stockfish ou outros jogadores, rever partidas, acompanhar rating, treinar posições e estudar cursos introdutórios.

## Stack e arquitetura

- **API:** NestJS + TypeScript. A arquitetura modular, injeção de dependências, validação por DTO, WebSockets e suporte de testes tornam a stack adequada ao domínio.
- **Web:** React + TypeScript + Vite + React Router.
- **Persistência:** MySQL + Prisma ORM.
- **Regras:** `chess.js`, executada no servidor como autoridade dos movimentos.
- **Motor:** Stockfish 19 WASM single-threaded (build lite) incluído pelo pacote npm `stockfish`. O motor comunica por UCI em processo Node isolado.
- **Sessões:** Argon2id, access JWT de 15 minutos e refresh token aleatório rotacionado, guardado no MySQL somente como hash.

O pacote Stockfish utilizado é distribuído sob GPL-3.0; avalie e cumpra os termos da licença ao distribuir o produto.

### Diretórios

```text
apps/api/src/auth/       Cadastro, login, tokens, recuperação, sessões e email
apps/api/src/games/      Partidas, lances, matchmaking, análise e treinamento
apps/api/src/stockfish/  Execução do motor UCI
apps/api/src/courses/    Aulas e quizzes persistidos por usuário
apps/api/src/prisma/     Cliente e conexão MySQL
apps/api/prisma/         Schema e migrations
apps/web/src/            Rotas React, tabuleiro, páginas e estilos
docker/                  Dockerfiles e configuração Nginx
```

## Funcionalidades implementadas

- Cadastro e login com validação, hash Argon2id e rate limiting.
- Refresh token em cookie `HttpOnly`, `SameSite=Strict`, rotação e revogação por sessão.
- Recuperação de senha e verificação de email quando SMTP está configurado.
- Gerenciamento de sessões e revogação imediata de access tokens vinculados à sessão.
- Dashboard com partidas, resultados, rating da IA, histórico de rating, revisões e progresso.
- Partida jogável contra Stockfish: seleção de cor, tempo e nível estimado; tabuleiro legal; relógios; abandono; persistência FEN/PGN e lances.
- Matchmaking rápido entre usuários; o jogo é iniciado quando um segundo jogador entra na fila.
- Revisão Stockfish automática após o término, com classificação de lances, melhor lance, variação, explicação, gráfico e navegação.
- Exercícios derivados dos lances com erros da própria revisão; resposta validada pelo servidor e tentativas persistidas.
- Cursos iniciais com conteúdo, quiz validado no servidor e progresso persistido.
- WebSocket protegido por access token e verificação de participação para salas de jogo e chat.

O rating de força do motor é aproximado. São configurados `UCI_LimitStrength`, `UCI_Elo` e `Skill Level`; abaixo do menor Elo suportado pelo motor, a aproximação usa o nível de habilidade do Stockfish.

## Limitações conhecidas

- A detecção pedagógica de temas de revisão atualmente reconhece xeques, mates, capturas e posições gerais. Não afirma detectar com confiabilidade garfos, cravadas, espetos ou todos os temas posicionais.
- Análises cobrem todos os lances sem limite artificial de quantidade, mas podem levar tempo. São executadas assincronamente pela API em processo Stockfish separado; não há ainda fila/workers distribuídos nem limites de concorrência por usuário.
- O matchmaking rápido busca o primeiro jogo aberto no MySQL; ainda não usa faixa de rating, Redis ou Glicko-2. Rating Elo separado é atualizado nas partidas contra IA.
- Cursos incluídos são um conjunto introdutório pequeno; não há editor administrativo, cursos avançados ou material multimídia.
- Recuperação e verificação por email exigem SMTP; sem SMTP, recuperação retorna `503` explicitamente e cadastro funciona sem verificação.
- Redis está no Compose para evolução de filas/presença, mas não é dependência do fluxo atual.
- WAF, CDN, TLS, backups e mitigação de DDoS dependem da infraestrutura de produção. A aplicação não promete proteção absoluta contra DDoS.

## Banco e migrations

Modelos principais: `User`, `UserSession`, `PlayerProfile`, `Game`, `GameMove`, `GameReview`, `RatingHistory`, `TrainingSession`, `TrainingAttempt`, `EmailVerificationToken` e `PasswordResetToken`.

Configure `apps/api/.env` usando `apps/api/.env.example`. `DB_CONNECTION_LIMIT` controla o pool Prisma e tem padrão 1 para provedores MySQL com limite baixo de conexões. Aumente somente conforme a quota do seu plano.

Migrations são aplicadas automaticamente no `npm run dev` e na inicialização do container. Para aplicar manualmente:

```bash
cd apps/api
npx prisma migrate deploy
npx prisma generate
```

## Executar localmente

```bash
npm install
cp apps/api/.env.example apps/api/.env
# Configure DATABASE_URL e secrets no arquivo apps/api/.env
npm run dev
```

O frontend abre em `http://localhost:5173`; a API em `http://localhost:3001`. `npm run dev` executa os dois. Para um MySQL local, use `docker compose up mysql redis` em outro terminal; os dados locais usam usuário/senha apenas para desenvolvimento.

SMTP opcional:

```text
MAIL_HOST=smtp.example.com
MAIL_PORT=587
MAIL_USER=...
MAIL_PASSWORD=...
MAIL_FROM=ChessTrakiio <noreply@example.com>
PUBLIC_APP_URL=http://localhost:5173
```

Em produção, defina `NODE_ENV=production`, `JWT_ACCESS_SECRET` aleatório com pelo menos 32 caracteres, TLS e secrets por mecanismo seguro. Não use as credenciais do Compose em produção.

## Docker

```bash
docker compose up --build
```

Serviços locais: web `5173`, API `3001`, MySQL `3306`, Redis `6379`.

## Páginas

- `/`: landing page.
- `/register`, `/login`, `/forgot-password`, `/reset-password`, `/verify-email`, `/resend-verification`: autenticação e fluxo opcional de email.
- `/dashboard`: ratings, resultados, melhorias, treinos e partidas recentes.
- `/play`: configuração de partida contra Stockfish.
- `/matchmaking`: fila de partidas rápidas online.
- `/game/:id`: tabuleiro, relógio, lances e abandono.
- `/review/:id`: análise persistida e navegação lance a lance.
- `/training`: exercício individual baseado em revisão anterior.
- `/courses`, `/courses/:slug`: aulas e quizzes.
- `/history`: histórico de partidas.
- `/sessions`: sessões ativas e revogação.

## API principal

Todas as rotas abaixo são prefixadas por `/api`.

| Método | Rota | Uso |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Criar conta ou entrar |
| POST | `/auth/refresh`, `/auth/logout` | Rotacionar ou revogar cookie de sessão |
| POST | `/auth/forgot-password`, `/auth/reset-password` | Recuperar senha por email |
| POST | `/auth/verify-email`, `/auth/resend-verification` | Confirmar ou reenviar verificação |
| GET | `/auth/me`, `/auth/sessions` | Perfil e sessões |
| DELETE | `/auth/sessions/:id` | Revogar uma sessão |
| GET | `/games/dashboard`, `/games` | Dashboard e histórico |
| POST | `/games` | Criar partida contra IA ou sala de jogo |
| POST | `/games/matchmaking` | Entrar no pareamento rápido |
| GET | `/games/:id` | Estado e lances da partida |
| POST | `/games/:id/moves`, `/games/:id/resign` | Jogar ou abandonar |
| GET | `/games/:id/review` | Consultar/gerar revisão |
| GET | `/games/training/exercise` | Obter exercício derivado das revisões |
| POST | `/games/training/attempt` | Submeter e persistir resposta |
| GET | `/courses`, `/courses/:slug` | Cursos e conteúdo |
| POST | `/courses/:slug/answer` | Responder quiz e registrar progresso |

Movimentos usam `{ "from": "e2", "to": "e4", "promotion": "q" }`. Rotas privadas exigem `Authorization: Bearer <accessToken>`; o refresh token não é enviado pelo JavaScript, fica no cookie HttpOnly.

## WebSockets

O cliente autentica o handshake com `auth.token` contendo access token. Eventos: `game.join`, `game.joined`, `chat.send`, `chat.message`, `game.error`. O servidor só permite entrar em partidas das quais o usuário participa.

## Testes

```bash
npm test
npm run build
```

Os testes incluem validação de movimentos/xeque-mate e uma chamada real ao Stockfish WASM. Também foi validado manualmente o fluxo REST de cadastro, login, lances contra o motor, revisão, treinamento e cursos com conta temporária removida após o teste.
