# Auditoria da arquitetura social

## Situação encontrada

- Cadastro e login por email existem; refresh tokens são rotativos e as sessões são persistidas.
- O modelo `User` ainda combina identidade e autenticação. Não há conta OAuth, dados de perfil editáveis, privacidade, amizades, notificações sociais ou convites privados.
- Partidas persistem movimentos e aceitam matchmaking rápido básico, mas não têm protocolo de convite privado nem estado de prontidão.
- O WebSocket autentica sessões e salas de partida, mas ainda não fornece presença ou notificações sociais.
- A aplicação possui API NestJS e React SPA com módulos separados para auth, games, cursos e Stockfish.

## Plano incremental

1. Migrar os dados de identidade e adicionar provedores, configurações, amizades, notificações e convites com constraints.
2. Implementar Google OIDC validado no servidor e vinculação/desvinculação segura de credenciais.
3. Implementar configuração do perfil, avatar processado, perfis públicos e preferências.
4. Implementar busca, pedidos de amizade, lista, presença e notificações.
5. Implementar convites customizados e ciclo de vida de partidas privadas.
6. Implementar telas responsivas, testes de autorização e documentação final.

## Dependências externas

Google OAuth requer credenciais e URI de callback cadastradas no console Google. Verificação de email requer SMTP. Avatares são armazenados localmente no ambiente de desenvolvimento; produção deve usar armazenamento privado de objetos com política de retenção e backup.
