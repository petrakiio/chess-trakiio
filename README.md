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
- Partida jogável contra Stockfish: seleção de cor, tempo e rating estimado de 10 a 2800; tabuleiro legal; relógios; abandono; persistência FEN/PGN e lances.
- Modo Treinador opcional nas partidas contra Stockfish: configuração separada de ratings do motor e do jogador, partidas sem relógio, nível de explicação, frequência de dicas e visibilidade da avaliação; análises e progresso pedagógico são persistidos sem bloquear o tabuleiro.
- Resposta do Stockfish em segundo plano, com orçamento de busca variável pelo rating, complexidade da posição e tempo restante; o tabuleiro anima o lance assim que recebe a posição confirmada pelo servidor, sem aguardar uma consulta adicional.
- Desfazer turno em partidas ativas contra a IA: durante o pensamento remove o lance do jogador; após a resposta do motor remove ambos. FEN, PGN, relógios e histórico são restaurados em uma transação e a busca antiga é cancelada.
- Preferências de tabuleiro por conta: temas clássico/madeira/azul, peças Unicode/letras, velocidade de animação, coordenadas e efeitos. As preferências também são usadas na revisão e no treinamento.
- Matchmaking rápido entre usuários; o jogo é iniciado quando um segundo jogador entra na fila.
- Revisão Stockfish automática após o término, com classificação de lances, melhor lance, variação, explicação, gráfico e navegação.
- Exercícios derivados dos lances com erros da própria revisão; resposta validada pelo servidor e tentativas persistidas.
- Cursos iniciais com conteúdo, quiz validado no servidor e progresso persistido.
- WebSocket protegido por access token e verificação de participação para salas de jogo e chat.

O rating de força do motor é aproximado, não equivalente a um rating humano. A interface e a API aceitam qualquer inteiro de 10 a 2800. São configurados `UCI_LimitStrength`, `UCI_Elo` e `Skill Level`; abaixo do menor Elo suportado, o nível de habilidade é reduzido e, abaixo de 1000, lances alternativos e lances legais aleatórios calibram níveis mais acessíveis. Revisões e resultados de força baixa devem ser interpretados como aproximações. A animação das peças começa imediatamente após a confirmação do servidor, usa uma duração curta configurável pelas preferências do tabuleiro e cobre movimentos especiais; ela não bloqueia a interação nem aguarda o motor. Os controles de pensamento e takeback são garantidos por versão/FEN no banco dentro de cada instância da API; uma fila compartilhada não é configurada para implantação com múltiplas instâncias.

## Limitações conhecidas

- A detecção pedagógica de temas de revisão atualmente reconhece xeques, mates, capturas e posições gerais. Não afirma detectar com confiabilidade garfos, cravadas, espetos ou todos os temas posicionais.
- Análises cobrem todos os lances sem limite artificial de quantidade, mas podem levar tempo. São executadas assincronamente pela API em processo Stockfish separado; não há ainda fila/workers distribuídos nem limites de concorrência por usuário.
- O Treinador classifica os lances comparando avaliações antes/depois e mostra a melhor continuação e uma explicação progressiva baseada na linha do Stockfish. As categorias pedagógicas atuais cobrem xeques, capturas e cálculo geral; a detecção confiável de garfos, cravadas, espetos, sacrifícios, temas estratégicos e ameaças posicionais ainda não está implementada.
- O matchmaking rápido busca o primeiro jogo aberto no MySQL; ainda não usa faixa de rating, Redis ou Glicko-2. Rating Elo separado é atualizado nas partidas contra IA.
- Cursos incluídos são um conjunto introdutório pequeno; não há editor administrativo, cursos avançados ou material multimídia.
- Recuperação e verificação por email exigem SMTP; sem SMTP, recuperação retorna `503` explicitamente e cadastro funciona sem verificação.
- Redis está no Compose para evolução de filas/presença, mas não é dependência do fluxo atual.
- WAF, CDN, TLS, backups e mitigação de DDoS dependem da infraestrutura de produção. A aplicação não promete proteção absoluta contra DDoS.

## Banco e migrations

Modelos principais: `User`, `UserSession`, `PlayerProfile`, `BoardPreferences`, `Game`, `GameMove`, `GameReview`, `RatingHistory`, `TrainingSession`, `TrainingAttempt`, `EmailVerificationToken` e `PasswordResetToken`. `GameMove` guarda snapshots do relógio antes de cada lance para permitir a restauração fiel no takeback.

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
- `/play`: configuração de partida normal ou com Treinador contra Stockfish.
- `/matchmaking`: fila de partidas rápidas online.
- `/game/:id`: tabuleiro interativo, relógios, histórico de lances, estado de pensamento, takeback, abandono e painel progressivo do Treinador.
- `/review/:id`: análise persistida e navegação lance a lance.
- `/training`: exercício individual baseado em revisão anterior.
- `/courses`, `/courses/:slug`: aulas e quizzes.
- `/history`: histórico de partidas.
- `/sessions`: sessões ativas e revogação.
- `/settings`: perfil, privacidade, notificações e preferências do tabuleiro.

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
| POST | `/games/:id/takeback` | Desfazer o último turno contra Stockfish |
| GET | `/games/:id/review` | Consultar/gerar revisão |
| GET | `/games/:id/trainer?level=0..3` | Consultar análise pedagógica progressiva da partida |
| GET | `/games/training/exercise` | Obter exercício derivado das revisões |
| GET | `/games/training/progress` | Consultar resumo das categorias observadas no modo Treinador |
| POST | `/games/training/attempt` | Submeter e persistir resposta |
| GET | `/courses`, `/courses/:slug` | Cursos e conteúdo |
| POST | `/courses/:slug/answer` | Responder quiz e registrar progresso |
| GET, PATCH | `/profiles/me/board-preferences` | Consultar ou salvar preferências do tabuleiro |

Movimentos usam `{ "from": "e2", "to": "e4", "promotion": "q" }`. Rotas privadas exigem `Authorization: Bearer <accessToken>`; o refresh token não é enviado pelo JavaScript, fica no cookie HttpOnly.

Rotas privadas usam `Authorization: Bearer <access-token>`; o refresh token não é enviado pelo JavaScript e permanece no cookie HttpOnly.

## WebSockets

O cliente autentica o handshake com `auth.token` contendo access token. Eventos: `game.join`, `game.joined`, `chat.send`, `chat.message`, `game.error`. O servidor só permite entrar em partidas das quais o usuário participa.

## Testes

```bash
npm test
npm run build
```

`npm test` executa os testes da API (incluindo uma busca real do Stockfish WASM, movimentos especiais, persistência de PGN/relógios, takeback e cancelamento) e os testes React do tabuleiro (clique, lance ilegal, arrastar/soltar, promoção, animação após confirmação e preferências). A suíte do frontend também verifica que os breakpoints responsivos do layout estão presentes. `npm run build` compila e gera os bundles de API e web.
