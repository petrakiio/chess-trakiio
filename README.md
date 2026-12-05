# ChessTrakiio.com

## 1. Apresentação

ChessTrakiio é uma plataforma web de xadrez competitivo e educacional construída para partidas reais, partidas contra IA e treinamento progressivo com Stockfish.

## 2. Stack

- **Backend:** NestJS + TypeScript. Escolhido pela organização modular, suporte nativo a WebSockets, DTO validation, DI e testes.
- **Frontend:** React 19 + TypeScript + Vite.
- **Banco:** MySQL + Prisma.
- **Tempo real:** Socket.IO.
- **Regras:** `chess.js`.
- **Segurança:** Argon2id, JWT, validação de schema, Helmet e CORS.
- **Infraestrutura:** Docker Compose, Redis e Nginx.

## 3. Arquitetura

```text
apps/api          API NestJS modular
apps/web          SPA React
packages/         contratos compartilhados futuros
docker/           imagens e proxy
docs/             documentação ampliada
```

O backend é separado por módulos de autenticação, sessões, partidas, matchmaking, rating, treinamento, cursos e análise. O Stockfish deverá executar em worker isolado e trabalhar por filas para não bloquear requisições HTTP.

## 4. Banco de dados

Entidades centrais:

- `User`, `UserSession`
- `PlayerProfile`
- `Game`, `GameMove`
- `TrainingSession`

As migrations Prisma estão em `apps/api/prisma/migrations`. O servidor mantém o FEN da partida como estado de autoridade e registra PGN e movimentos históricos.

## 5. Autenticação

- Senhas criptografadas com Argon2id.
- Access token curto com duração de 15 minutos.
- Refresh token aleatório armazenado apenas como hash SHA-256 no banco.
- O refresh token é rotacionado a cada uso.
- Reutilização invalida os tokens ativos da família.
- DTOs impedem campos não previstos e validam email, usuário e força da senha.

## 6. API

### Cadastro

```http
POST /api/auth/register
Content-Type: application/json

{"email":"jogador@example.com","username":"jogador","password":"SenhaForte123"}
```

Resposta:

```json
{"accessToken":"jwt","refreshToken":"token-secreto"}
```

### Login

```http
POST /api/auth/login
Content-Type: application/json

{"email":"jogador@example.com","password":"SenhaForte123"}
```

### Renovar

```http
POST /api/auth/refresh
x-refresh-token: token-secreto
```

### Criar partida

```http
POST /api/games
Authorization: Bearer jwt
Content-Type: application/json

{"mode":"RAPID","timeMs":600000}
```

### Enviar lance

```http
POST /api/games/{id}/moves
Authorization: Bearer jwt
Content-Type: application/json

{"from":"e2","to":"e4","promotion":null}
```

O servidor reconstrói o tabuleiro do FEN persistido e rejeita turnos errados e movimentos ilegais.

## 7. WebSockets

- `game.join`: entra na sala da partida.
- `game.joined`: confirmação do servidor.
- `chat.send`: envia mensagem limitada a 500 caracteres.
- `chat.message`: distribui mensagem aos participantes.

## 8. Páginas

- Landing: apresentação e entrada no produto.
- Cadastro/Login: autenticação.
- Dashboard: evolução e atalhos.
- Jogar: criação de partidas rápidas.
- Treinamento: futuramente exercícios adaptativos com Stockfish.

## 9. Execução

```bash
npm install
cp apps/api/.env.example apps/api/.env
npx prisma generate --schema apps/api/prisma/schema.prisma
npm run dev
```

## 10. Docker

```bash
docker compose up --build
```

Serviços: MySQL `3306`, Redis `6379`, API `3001` e web `5173`.

## 11. Testes

```bash
npm test
```

Os testes atuais cobrem regras básicas de abertura e xeque-mate. Testes de autenticação, rate limiting, matchmaking e reconexão devem ser ampliados antes de produção.

## 12. Deploy e segurança

Defina secrets fortes em produção, TLS, WAF/CDN e limites de requisição no proxy. Docker não substitui mitigação de DDoS. Logs, monitoramento e backups MySQL são obrigatórios.
