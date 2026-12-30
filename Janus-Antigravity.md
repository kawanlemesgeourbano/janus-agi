# Continuação do Janus no Antigravity

Atue como responsável técnico pelo Janus para Windows. Abra o repositório extraído, leia README.md, docs/JANUS-AI.md, docs/PLUGINS.md, src/app e src/modules/oficina. Trabalhe sobre a versão 2.1.0-alpha.2. Confirme o estado atual pelo código e pelos testes. Preserve mudanças locais. Comece pela etapa 0. Faça uma etapa de cada vez, em branch própria, apresente os testes e aguarde minha escolha da próxima. Não publique releases nem envie arquivos da empresa.

## Objetivo e rotina

A Produção desenha quadras, lotes e edificações, preenche atividades extras e vincula a base da prefeitura no GeoSystem. No chaveamento, usa atalhos para copiar a divergência oficial. Controle de Qualidade confere e devolve pendências. Gerência e Atendimento Externo revisam situações finais. A identificação operacional é ID_shape, associada ao município, projeto e camada. Preserve zeros iniciais. PROTOCOLO, CCI, inscrição imobiliária e ID_shape são identificadores distintos. Só relacione por regra explícita. Um polígono pode ter vários vínculos.

O GeoSystem é fechado. Deixe controle de teclado, cliques e automação interna para outro projeto. O usuário decide o que copiar e aplicar. A IA é opcional para exceções. Operações diárias devem funcionar sem chave, Python, QGIS ou internet quando a própria função não exigir esses componentes.

## Inventário de partida

- Tauri 2, Rust, Svelte 5, TypeScript e Vite. Projetos, parâmetros, catálogo de divergências, atalhos, importação, preferências, perfis por setor, modo local, integração opcional com Supabase, plugins de fontes e menu circular.
- JanusAI com provedores configuráveis, chat com Markdown, streaming, serviço Python isolado, ferramentas geoespaciais, histórico e ponte janus_qgis_bridge. Verifique no código quais operações são realmente nativas do GeoAgent e quais são ferramentas próprias. Uma resposta do chat não comprova que uma ação ocorreu.
- Check e Guias é uma tela nativa. Janus Check lê CSV, aponta linhas inconsistentes e copia identificadores únicos em partes. Guias importa um .janusbase em IndexedDB, pesquisa trechos por palavras, sinônimos e manual, mostra referências e imagens. O gerador em tools usa os formatos dos documentos iniciais. A base é privada e separada. O Apps Script de Inhumas foi arquivado para referência. Seu motor completo de comparação ainda precisa ser implementado.
- Janus Vision já implementado em src/modules/vision e src-tauri/src/vision.rs. Consulte docs/VISION.md. Preserve OCR offline, calibração por projeto, região opcional de referência, prévia, revisão de sinal e bloqueio de cópia se os recortes mudarem. Falta validar captura e atalhos em Windows real.
- O atualizador antigo está desativado. Não ligue ao repositório anterior. Os ambientes compartilham os dados locais do Janus. Faça backup antes de migrações.

## Etapa 0 • Estabilizar e reproduzir

No Windows x64, use Node 22 ou 24, Rust MSVC, ferramentas C++ e WebView2. Rode npm ci, npm test, npm run build, cargo test --manifest-path src-tauri/Cargo.toml --locked e npm run tauri build -- --no-bundle. Teste o executável em pasta limpa. Abra Check e Guias em 320×480, 460×740 e tela grande, claro e escuro. Teste importação, reinício, remoção da base, imagens, acentos e clipboard. No CSV original são 21 linhas de dados, com uma sem protocolo na linha 22. Use exemplos sintéticos para imóveis construídos. Preserve atalhos, chat e QGIS. Documente falhas com comandos e logs sem credenciais. Confira o workflow Windows sem publicar release.

## Etapa 1 • Regras municipais e Janus Check

Crie configuração versionada por projeto com mapeamento de colunas, identificador de saída, campos obrigatórios, tolerâncias, arredondamento, textos oficiais e fonte. Não misture Inhumas e Patos de Minas. Ofereça prévia da importação e diferenciação entre erro, aviso e regra sem dados suficientes. Processe grandes CSV em worker com cancelamento. Porte o Apps Script por partes, incluindo comparação exata, aproximação textual como sugestão, validação de valores, combinações cadastrais e relatório. Preserve o texto oficial. Mostre valor encontrado, esperado, linha, código e regra. Teste com comparação lado a lado dos resultados do script usando exemplos aprovados.

## Etapa 2 • Guias

Adicione aos Guias filtro automático por município, versão e links entre regras e exemplos, preservando acesso manual ao original.

## Etapa 3 • Janus Flow, setores e Janus Connect

Configure conjuntos padrão por setor. Produção recebe divergências, fila e Vision. Qualidade recebe Check, Geo e conferência. Gerência e Atendimento recebem filtros de revisão, devolução, histórico e relatórios. Valide permissões no servidor. Permita vincular Google Planilhas pelo link com autenticação apropriada e mapeamento de bairro, quadra, ID SHAPE, CCI, colaborador, data, situação, informações e conferência. Implemente reserva atômica da próxima quadra disponível, com bloqueio no servidor e idempotência. Dois usuários simultâneos não podem receber a mesma tarefa. Preserve múltiplas conferências, diurno e noturno, lotes e vínculos por quadra. Exiba observações anteriores antes de iniciar. Connect deve entregar convite identificando remetente e quadra, com aceitar, recusar, expirar e silenciar.

## Etapa 4 • Janus Geo

Teste a ponte no QGIS 4.4 e perfil real. Solicite SHP acompanhado de DBF, SHX, PRJ e CPG ou GeoPackage. Verifique CRS, geometrias inválidas, campos vazios, sobreposição e edificações fora dos lotes. Localize no mapa por ID_shape. Proponha padronização de QD sem duplicar prefixos e associação de bairro por sobreposição, sinalizando fronteiras e empates. Use índice espacial para dezenas de milhares de lotes. Compare o logradouro cadastral com a rua vinculada e a testada do lote. Considere esquinas, múltiplas frentes, grafias alternativas e vias sem nome. Não decida apenas pela rua mais próxima. Sugira divergência com evidências. Toda gravação exige prévia, confirmação, cópia de segurança e opção de desfazer.

## Etapa 5 • IA opcional e distribuição

Meça tempo até o primeiro texto e duração total. Teste cancelamento, indisponibilidade 503, limites 429 e falhas 403 com servidor simulado. Faça retentativas limitadas apenas em operações seguras. Não duplique escritas. Use apenas ferramentas autorizadas e confirmação de edição. Nunca envie cadastro, captura ou base privada a provedores sem autorização. Valide empacotamento, dependências e licenças. Configure o novo canal assinado apenas quando houver destino e chaves próprios.

## Entrega de cada etapa

Informe arquivos alterados, testes executados, limites conhecidos e roteiro de validação no Windows. Atualize o README, gere ZIP portátil e SHA-256, mantenha dados de trabalho fora do Git e entregue um resumo para a próxima sessão. Não assuma que um recurso planejado está pronto.
