# Auditoria da arquitetura social

## Implementado

- Migração MySQL aplicada com modelos de provedores, perfil, privacidade, preferências, amizades, notificações e convites.
- Google Sign-In verifica ID tokens e nonce no backend; contas existentes exigem vínculo autenticado e a desvinculação protege a última credencial.
- Configuração do perfil, controles de privacidade, preferências de notificação e perfil público.
- Avatar enviado e normalizado para WebP de até 512×512; perfis públicos mostram estatísticas e histórico público conforme as preferências.
- Busca de jogadores, solicitações/aceitação/recusa/cancelamento de amizades e remoção de amigos.
- Caixa de notificações e presença WebSocket para uma instância da API.
- Convites privados para amigos com escolha de modalidade, relógio, incremento e cor; aceitação cria a partida persistida e convites expiram em 15 minutos.
- Partidas sem relógio não descontam tempo nem são encerradas por timeout.
- Telas responsivas de perfil, configurações e recursos sociais.

## Pendências

- Armazenamento de avatares em serviço de objetos privado para produção; o upload atual usa disco local.
- Sincronização de convites e partidas em tempo real; o tabuleiro atualmente atualiza por polling.
- Entrega de notificações por email; as preferências são armazenadas, mas ainda não há envio.
- Presença distribuída entre múltiplas instâncias requer um armazenamento compartilhado.
- Testes ponta a ponta dos fluxos sociais e documentação de deploy.

## Dependências externas

Google OAuth requer credenciais cadastradas no console Google. Verificação de email requer SMTP. Para produção, configure armazenamento privado de objetos com política de retenção e backup para avatares.

Configure o mesmo OAuth Client ID em `apps/api/.env` (`GOOGLE_CLIENT_ID`) e `apps/web/.env` (`VITE_GOOGLE_CLIENT_ID`), e cadastre a origem do site como origem JavaScript autorizada no Google Cloud Console.
