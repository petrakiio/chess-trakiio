# Auditoria da arquitetura social

## Implementado

- Migração MySQL aplicada com modelos de provedores, perfil, privacidade, preferências, amizades, notificações e convites.
- Configuração do perfil, controles de privacidade, preferências de notificação e perfil público.
- Busca de jogadores, solicitações/aceitação/recusa/cancelamento de amizades e remoção de amigos.
- Caixa de notificações e presença WebSocket para uma instância da API.
- Convites privados para amigos com escolha de modalidade, relógio, incremento e cor; aceitação cria a partida persistida e convites expiram em 15 minutos.
- Partidas sem relógio não descontam tempo nem são encerradas por timeout.
- Telas responsivas de perfil, configurações e recursos sociais.

## Pendências

- Google OIDC e vinculação/desvinculação segura de provedores.
- Upload e processamento de avatares; o perfil aceita atualmente apenas URL HTTPS.
- Sincronização de convites e partidas em tempo real; o tabuleiro atualmente atualiza por polling.
- Entrega de notificações por email; as preferências são armazenadas, mas ainda não há envio.
- Presença distribuída entre múltiplas instâncias requer um armazenamento compartilhado.
- Testes ponta a ponta dos fluxos sociais e documentação de deploy.

## Dependências externas

Google OAuth requer credenciais cadastradas no console Google. Verificação de email requer SMTP. Para produção, avatares devem usar armazenamento privado de objetos com política de retenção e backup.
