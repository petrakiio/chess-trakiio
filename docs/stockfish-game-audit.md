# Auditoria: Stockfish e experiência de partida

## Situação da implementação

- `StockfishService.analyze` inicia um processo Stockfish para cada chamada, configura força e aguarda `bestmove`. A busca usa somente `go depth`; não há limite de tempo variável, sinal de cancelamento, leitura de stderr nem limite global de processos.
- `GamesService.move` aguarda a análise do motor dentro da requisição HTTP e só persiste o lance do jogador e a resposta da IA em conjunto. O processo é assíncrono em Node, mas a resposta HTTP e o turno do usuário ficam bloqueados pela análise.
- A aplicação usa `busy` como indicador genérico durante a requisição; não há estado de motor persistido/consultável nem animação de pensamento.
- Relógios são calculados usando `lastMoveAt`; `GameMove` persiste SAN e snapshots FEN, mas não relógios antes/depois. Não existe restauração de lances.
- O tabuleiro renderiza as peças nas casas finais e dá suporte a seleção por clique, lances legais e promoção. Ainda não possui arrastar/soltar, coordenadas, último lance, xeque, animação, temas ou preferências de tabuleiro.
- O estado da partida é consultado por polling a cada 2,5 s; movimentos usam POST seguido de GET. Não há chave de idempotência ou controle de versão de posição para bloquear requisições simultâneas/obsoletas.
- O PGN é reconstruído a partir da posição e dos movimentos em memória antes de persistir. Revisões analisam os snapshots FEN dos lances persistidos; eliminar uma cauda de lances precisa atualizar os dois registros coerentemente.

## Riscos a corrigir

1. Requisições de lance concorrentes podem analisar a mesma posição antes de persistir, causando duplicidade ou conflito de unicidade no ply.
2. Uma análise iniciada antes de uma desistência, timeout ou takeback não tem mecanismo para cancelar ou verificar se a posição ainda é atual.
3. Executar Stockfish por lance e por posição de revisão aumenta inicialização e uso simultâneo de CPU; cada chamada também pode manter a requisição aberta até o timeout de 15 s.
4. A latência do motor não considera rating, complexidade da posição ou limites do relógio.
5. O tempo restante antes/depois de cada lance não está armazenado, então takeback fiel do relógio requer snapshots por lance ou regra explícita de restauração.
6. Mudanças visuais só podem ser aplicadas depois da resposta confirmada pelo servidor; a UI deve manter FEN autoritativo e nunca simular um lance aceito antes dessa resposta.

## Plano incremental

1. Implementar orçamento de busca por rating/posição no UCI e execução de resposta da IA desacoplada da requisição do jogador, com controle contra jobs obsoletos e duplicados.
2. Adicionar estados de jogo e feedback de pensamento; animar transições só após confirmação autoritativa.
3. Reorganizar tabuleiro, informações dos jogadores, relógio e notação, com layout responsivo.
4. Persistir snapshots de relógio/posição necessários e implementar takeback atômico, invalidando análise e revisão obsoletas.
5. Persistir preferências de tema, peças, coordenadas e velocidade de animação.
6. Expandir testes de integração e documentar limites, configuração e operação.

## Progresso da implementação

- Etapa 1 (auditoria): concluída e commitada.
- Etapa 2 (pensamento do motor): orçamento variável por rating/complexidade, UCI `go movetime`, cancelamento por `AbortSignal`, turnos de IA assíncronos, versão/FEN como compare-and-set, recuperação de jobs pendentes na inicialização e erro/retry explícitos.
- O orçamento é limitado a 4 s por lance e reduzido conforme o relógio restante; posições táticas podem solicitar MultiPV 2. Revisões existentes mantêm o fluxo `go depth`.

## Limites de execução

O motor é executado como processo filho e não bloqueia o event loop do Node, mas a implementação atual mantém a requisição HTTP aguardando. Para múltiplas instâncias, proteção robusta contra jobs concorrentes e presença de jobs exigirá coordenação compartilhada; o primeiro estágio pode garantir consistência no banco e por instância sem introduzir uma fila externa.
