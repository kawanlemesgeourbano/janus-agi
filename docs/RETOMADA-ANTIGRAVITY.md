# Retomada no Antigravity

A versão do aplicativo continua 2.1.0-alpha.2. O arquivo Janus-Antigravity.md registra o planejamento anterior. Esta atualização cobre o Check 1.1 a 1.4 e o início das rotinas de cadastro no QGIS.

## Estado entregue

- Check com três modos, validação por CCI, relatórios CSV e regras locais por projeto. Aferir desligado dispensa a comparação dos pisos do desenho com a atividade. Veja README.md e src/modules/oficina.
- JanusAI com Cadastro, Conversa e Mais. A ponte 0.3.0 usa PyQGIS para conferir a camada inteira e localizar por ID_SHAPE. O FID é auxiliar. Comandos locais preparam rotinas sem enviar dados ao modelo. Veja docs/JANUS-AI.md.
- No Windows, dados migrados para %USERPROFILE%\Documents\Janus, fora do OneDrive. Preserve também o AppData, que contém os ambientes Python. A preparação assistida do Python pede confirmação.
- Código em src/modules/janus-ai, qgis_plugin/janus_qgis_bridge e src-tauri/src. Após atualizar a ponte no perfil do QGIS, desative e reative o complemento.

## Validação e próximos testes

No Windows x64 com Node 24 e Rust MSVC passaram 77 testes JS e 36 Rust. Build Tauri sem bundle validado, com 31 avisos Svelte. Conferência e localização testadas pela interface com QGIS 4.4. Serviço Python 3.11 e catálogo de nove ferramentas responderam.

Pendências para retomar com o usuário

1. Recolher as sugestões de uso do Check. Validar o cruzamento com arquivos reais do mesmo município. Testes integrados de cruzamento usaram exemplos fictícios.
2. Validar instalação assistida em Windows sem Python e a conversa generativa com provedor autorizado.
3. Refinar exceções de quadras e a análise de vértices. Junções em T podem ser válidas. Não corrigir geometrias automaticamente.
4. Manter relatórios, cadastros, credenciais, bases privadas e arquivos de trabalho fora do Git.

Para reproduzir, execute npm ci, npm test, npm run build, cargo test --manifest-path src-tauri/Cargo.toml --locked e npm run tauri build -- --no-bundle. Para gerar o portátil, execute python scripts/package-portable.py --exe src-tauri/target/release/janus.exe --output release-out.
