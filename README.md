# Janus · 2.1.0-alpha.2

Aplicativo portátil para rotinas de cadastro e geoprocessamento, com Tauri 2 e Svelte 5. Este código inicia uma nova linha de desenvolvimento sem histórico Git. Consulte [o plano para o Antigravity](Janus-Antigravity.md).

## Janus Vision

Abra **Vision** para calibrar as diferenças de lote e construção ou testar uma imagem. Consulte o [guia de calibração](docs/VISION.md). O OCR local funciona sem chave de IA. Antes de usar, confira os modelos e a regra do município.

## Usar

Feche a versão anterior e guarde uma cópia de %LOCALAPPDATA%\Janus\dados. Extraia o pacote Windows em uma pasta nova. Mantenha a DLL junto do executável. Abra Janus.exe e escolha conta local se não houver Supabase configurado. Os dados locais são compartilhados com a instalação anterior. A versão experimental não tem assinatura de distribuição e o canal de atualizações do projeto antigo está desativado.

Abra **Check e Guias** nas abas ou na barra lateral do painel clássico.

- **Janus Check** lê CSV em UTF-8 ou Windows-1252 com vírgula, ponto e vírgula ou tabulação, até 15 MB. Escolhe a primeira coluna disponível pela prioridade PROTOCOLO, Código, Código do imóvel, CCI e ID_shape. Verifique o nome exibido antes de copiar. Os códigos são únicos, mantêm zeros iniciais e ficam em partes de até 10.000 bytes. Linhas malformadas ou sem chave ficam só na revisão.
- A auditoria confere identificação, lote vago com construção ou pavimentos, quantidade de pisos, campos numéricos e diferenças de área conforme as colunas disponíveis. Usa margem aritmética de 0,01 m² e ignora a comparação quando Aferir é Não. A diferença de construção exige área anterior ou declarada. O resultado não certifica conformidade municipal. Não executa o Apps Script. Os dados do CSV ficam em memória enquanto a tela está aberta.
- **Guias e exemplos** recebe o arquivo privado Janus.janusbase após extração. Selecione o manual e digite termos da dúvida. Os resultados são trechos literais por relevância com referências e imagens. O armazenamento é local em IndexedDB por perfil WebView, sem criptografia adicional. Remover base exclui a cópia importada. A troca substitui a base anterior. As duas funções funcionam sem IA, Python e QGIS.

## Novo repositório

Crie no GitHub um repositório vazio, preferencialmente privado. Extraia apenas o ZIP de fontes e abra o terminal na pasta que contém package.json. Confira os arquivos antes do primeiro commit. Não envie materiais internos, dados, chaves ou executáveis.

```sh
git init -b main
git add .
git status --short
git commit -m "Janus 2.1 alpha com Check e Guias offline"
git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
git push -u origin main
```

Em Actions, execute Build Windows Portable Release com a tag vazia para testar e baixar o artefato sem publicar release. O fluxo exige que Actions esteja habilitado. Revise marcas, licenças e documentação antes de distribuir. O código histórico de atualização permanece desativado por FORK_OFFLINE em src-tauri/src/updates.rs. Defina seu próprio destino, validação e chave pública antes de reativar.

## Desenvolvimento Windows x64

Use Node 22 ou 24, Rust MSVC estável, Build Tools com C++, WebView2 e Python para o empacotamento.

```sh
npm ci
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri build -- --no-bundle
python scripts/package-portable.py --exe src-tauri/target/release/janus.exe --output release-out
```

Use npm run tauri dev para o ambiente local. Para regenerar o acervo original, instale python-docx, Pillow e PyMuPDF em ambiente isolado e execute python tools/gerar_acervo.py ENTRADA SAIDA. Use a pasta plana com os nomes originais e uma pasta de saída inexistente fora do repositório. O gerador é específico para a estrutura dos documentos iniciais. Revise seções e legendas ao trocar documentos.

## Referências

- [Plugins](docs/PLUGINS.md) e [criação de módulos](docs/CRIAR-PLUGINS.md)
- [JanusAI e integração com QGIS](docs/JANUS-AI.md)
- [Créditos](CREDITS.md), [ativos](LICENSE-ASSETS.md), [Coucou](LICENSE-COUCOU) e [avisos](THIRD-PARTY-NOTICES.txt)

Documentos de atualização e roadmap anteriores representam a versão de origem. O plano desta edição está em Janus-Antigravity.md.

### Check por projeto

Em Check e Guias, escolha o projeto correto antes da conferência. O processamento é local. Aceita CSV ou TSV de até 40 MB por arquivo em UTF-8 ou Windows-1252. Para XLSX, salve a aba como CSV preservando os zeros iniciais do CCI.

- **Atividades extras** usa o layout completo de atividades do GeoSystem. Com Aferir = Não, a diferença entre QUANT.PISO e Quantidade de pisos é ignorada por padrão. As demais validações continuam.
- **Conferência cruzada** recebe atividades e relatório de divergências. Compara o CCI textual exato, preserva ocorrências repetidas e sinaliza conflitos. O relatório pode ser paginado (Código imóvel, Data, Tipo e Descrição) ou tabular (CCI, Tipo, Descrição). Confira a origem de arquivos sem identificação do município. CCIs exclusivos do relatório entram no contador de não vinculados.
- **Descrições de divergências** compara o relatório com os textos do catálogo ativo, tolerando diferenças de acento, caixa e pontuação e reconhecendo marcadores de área e lote. Texto desconhecido ou truncado exige revisão humana.
- **Regras do projeto** guarda as preferências localmente por ID de projeto. Use Exportar modelo CSV para editar as colunas Divergência, Aferir, Homologado, Atividades, Pisos, Fracionado e Publicidade. Aferir e Homologado aceitam Sim ou Não. Atividades aceita Lote ou Completa. Os demais aceitam Obrigatório ou Vazio. Campo em branco mantém o comportamento padrão. Fracionamento obrigatório aplica-se somente a imóveis com mais de um piso. O CSV substitui os critérios das categorias importadas. As sugestões do PDF com texto extraível preservam campos não inferidos. Revise, aplique ao rascunho e salve. Não há sincronização dessas preferências.
- **Exportar tudo** inclui todos os apontamentos, mesmo quando há filtros. Importe o CCI como texto no Excel. Casos condicionais e divergências sem regras não devem ser tratados como decisões automáticas.

### Interface simplificada e dados locais

O JanusAI abre em Cadastro. Para localizar, escolha Localizar por ID_SHAPE ou use o comando local `/cadastro localizar lote 000123`. Confira a camada e clique em Localizar no QGIS. Uma ocorrência única é centralizada. Se houver várias, confira o FID. As rotinas de cadastro não exigem o serviço Python do JanusAI.

No Windows, a primeira abertura copia as preferências e os dados dos plugins para `%USERPROFILE%\Documents\Janus\dados` se o destino estiver disponível e ainda não existir. A pasta antiga em `%LOCALAPPDATA%\Janus\dados` é preservada. Não exclua essa pasta, pois contém os ambientes virtuais Python usados pelo Janus. Versões antigas continuam usando a pasta anterior. A documentação fica em `%USERPROFILE%\Documents\Janus\Informacoes`. O armazenamento do WebView2 e as credenciais do Windows continuam independentes.

Se faltar o ambiente para ferramentas avançadas, o JanusAI oferece uma instalação em segundo plano após confirmação. Se necessário, usa WinGet para instalar Python 3.12 por usuário antes de preparar as dependências. Com um ambiente já preparado, Iniciar Python inicia o serviço e abre Diagnóstico.
