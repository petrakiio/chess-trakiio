# Auditoria: Stockfish e experiência de partida

## Situação no início da implementação

- `StockfishService.analyze` inicia um processo Stockfish para cada chamada, configura força e aguarda `bestmove`. A busca usa somente `go depth`; não há limite de tempo variável, sinal de cancelamento, leitura de stderr nem limite global de processos.
- `GamesService.move` aguarda a análise do motor dentro da requisição HTTP e só persiste o lance do jogador e a resposta da IA em conjunto. O processo é assíncrono em Node, mas a resposta HTTP e o turno do usuário ficam bloqueados pela análise.
- A aplicação usa `busy` como indicador genérico durante a requisição; não há estado de motor persistido/consultável nem animação de pensamento.
- Relógios são calculados usando `lastMoveAt`; `GameMove` persiste SAN e snapshots FEN, mas não relógios antes/depois. Não existe restauração de lances.
- O tabuleiro renderiza as peças nas casas finais e dá suporte a seleção por clique, lances legais e promoção. Ainda não possui arrastar/soltar, coordenadas, último lance, xeque, animação, temas ou preferências de tabuleiro.
- O estado da partida é consultado por polling a cada 2,5 s; movimentos usam POST seguido de GET. Não há chave de idempotência ou controle de versão de posição para bloquear requisições simultâneas/obsoletas.
- O PGN é reconstruído a partir da posição e dos movimentos em memória antes de persistir. Revisões analisam os snapshots FEN dos lances persistidos; eliminar uma cauda de lances precisa atualizar os dois registros coerentemente.

## Riscos identificados na auditoria original

1. Requisições de lance concorrentes podem analisar a mesma posição antes de persistir, causando duplicidade ou conflito de unicidade no ply.
2. Uma análise iniciada antes de uma desistência, timeout ou takeback não tem mecanismo para cancelar ou verificar se a posição ainda é atual.
3. Executar Stockfish por lance e por posição de revisão aumenta inicialização e uso simultâneo de CPU; cada chamada também pode manter a requisição aberta até o timeout de 15 s.
4. A latência do motor não considera rating, complexidade da posição ou limites do relógio.
5. O tempo restante antes/depois de cada lance não está armazenado, então takeback fiel do relógio requer snapshots por lance ou regra explícita de restauração.
6. Mudanças visuais só podem ser aplicadas depois da resposta confirmada pelo servidor; a UI deve manter FEN autoritativo e nunca simular um lance aceito antes dessa resposta.

## Plano incremental original

1. Implementar orçamento de busca por rating/posição no UCI e execução de resposta da IA desacoplada da requisição do jogador, com controle contra jobs obsoletos e duplicados.
2. Adicionar estados de jogo e feedback de pensamento; animar transições só após confirmação autoritativa.
3. Reorganizar tabuleiro, informações dos jogadores, relógio e notação, com layout responsivo.
4. Persistir snapshots de relógio/posição necessários e implementar takeback atômico, invalidando análise e revisão obsoletas.
5. Persistir preferências de tema, peças, coordenadas e velocidade de animação.
6. Expandir testes de integração e documentar limites, configuração e operação.

## Progresso da implementação

- Etapa 1 (auditoria): concluída.
- Etapa 2 (pensamento do motor): orçamento variável por rating/complexidade, UCI `go movetime`, cancelamento por `AbortSignal`, turnos de IA assíncronos, versão/FEN como compare-and-set, recuperação de jobs pendentes na inicialização e erro/retry explícitos.
- Etapa 3 (animações): transições de peça, roque, captura, último lance e xeque são apresentados após a atualização autoritativa do FEN; o estado de pensamento do motor é explícito.
- Etapa 4 (interface): informações dos jogadores e relógios junto ao tabuleiro, notação por número de lance, coordenadas, arrastar/soltar e layout responsivo.
- Etapa 5 (takeback): snapshots de relógio em cada novo lance; desfazer um lance do jogador enquanto o motor pensa ou o turno inteiro após a resposta. A alteração de FEN, PGN, relógios e histórico ocorre em transação; jobs de motor e revisões persistidas são invalidados.
- Etapa 6 (preferências): tema, conjunto de peças, velocidade, coordenadas e efeitos salvos por usuário e aplicados em partidas, revisões e treinamento.
- Etapa 7 (regressões): testes de movimentos especiais e persistência na API, busca/cancelamento do Stockfish, takeback e interação do tabuleiro React.
- Etapa 8 (documentação): instruções de operação e limites adicionados ao README.
- O orçamento é limitado a 4 s por lance e reduzido conforme o relógio restante; posições táticas podem solicitar MultiPV 2. Revisões existentes mantêm o fluxo `go depth`.

## Limites de execução

O motor é executado como processo filho e não bloqueia o event loop do Node; o lance do jogador é persistido e respondido antes da busca da IA. A consistência de posição usa compare-and-set no banco e o cancelamento de processos é local à instância. Implantação com múltiplas instâncias ainda exige coordenação compartilhada de jobs.

## Correções de animação e faixa de rating

- A resposta confirmada do POST do lance atualiza o tabuleiro diretamente; não é necessário esperar pelo próximo polling GET. Atualizações que já contenham o lance do jogador e a resposta da IA são reproduzidas como uma sequência a partir do FEN visível, enquanto takebacks restauram a posição sem animar lances para frente.
- O tabuleiro anima movimentos normais, capturas, roque, promoção e en passant, por clique ou drag-and-drop. A duração curta vem da preferência de velocidade; o estado lógico é atualizado pela resposta do servidor, sem temporizador artificial antes do movimento ou espera pela análise do motor.
- Rating de partida agora aceita inteiros de 10 a 2800 na interface e na validação da API. O controle numérico e o slider usam a mesma escala contínua, com rótulos de dificuldade para iniciantes.
- Stockfish recebe Elo limitado ao mínimo suportado pelo motor e uma progressão contínua de `Skill Level`. Abaixo de 1000, o jogo ainda enfraquece as escolhas com alternativas MultiPV e seleção calibrada de lances legais, mais frequente nos níveis baixos. Isso proporciona diferenças reais de força, mas não reproduz fielmente rating humano.
- Testes cobrem os limites e valores intermediários, execução real do Stockfish nos extremos, alternativas MultiPV em rating baixo, interação do slider/campo numérico e animações de movimentos especiais e takeback.

## Modo Treinador em tempo real

- Partidas AI podem persistir configurações independentes para rating do Stockfish e rating de referência do jogador, modalidade sem tempo, detalhamento, frequência das dicas e exibição da avaliação.
- Depois da resposta do Stockfish (ou do fim da partida), a API analisa cada lance ainda não processado em segundo plano. As buscas antes/depois de cada lance são sequenciais para não iniciar dois processos de análise de uma vez; o tabuleiro continua disponível.
- As análises guardam classificação, melhor lance, continuação adversária, categoria observada e dicas progressivas. A rota de feedback entrega somente o nível solicitado, respeitando a configuração de ocultar avaliações. A rota de progresso agrega categorias dos lances do jogador.
- Takeback remove também as análises correspondentes aos lances removidos.
- O reconhecimento pedagógico é deliberadamente factual e limitado às continuações calculadas: identifica xeques e capturas observáveis e usa cálculo como categoria geral. Ainda não detecta de forma confiável garfos, cravadas, espetos, sacrifícios nem conceitos posicionais; não se deve interpretar a categoria geral como prova de um tema tático.
