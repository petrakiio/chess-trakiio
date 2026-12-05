# Auditoria da arquitetura social

## Implementado

- Migração MySQL aplicada com modelos de provedores, perfil, privacidade, preferências, amizades, notificações e convites.
- Configuração do perfil, controles de privacidade, preferências de notificação e perfil público.
- Busca de jogadores, solicitações/aceitação/recusa/cancelamento de amizades e remoção de amigos.
- Caixa de notificações e presença WebSocket para uma instância da API.
- Telas responsivas de perfil, configurações e recursos sociais.

## Pendências

- Google OIDC e vinculação/desvinculação segura de provedores.
- Upload e processamento de avatares; o perfil aceita atualmente apenas URL HTTPS.
- Convites customizados e ciclo de vida de partidas privadas.
- Entrega de notificações por email; as preferências são armazenadas, mas ainda não há envio.
- Presença distribuída entre múltiplas instâncias requer um armazenamento compartilhado.
- Testes ponta a ponta dos fluxos sociais e documentação de deploy.

## Dependências externas

Google OAuth requer credenciais cadastradas no console Google. Verificação de email requer SMTP. Para produção, avatares devem usar armazenamento privado de objetos com política de retenção e backup.
