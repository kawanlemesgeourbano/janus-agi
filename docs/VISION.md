# Janus Vision • uso local

1. Abra o projeto no painel clássico e clique na aba **Vision**. A calibração e os modelos ficam separados pelo ID do projeto no perfil local. Sem projeto, usa um perfil temporário de trabalho compartilhado entre sessões sem projeto.
2. Deixe o GeoSystem visível e o Janus fora dos campos. Selecione **Calibrar tela** e mova o ponteiro em até três segundos para o monitor que contém os campos. A calibração mostra uma imagem desse monitor. Evite exibir informações desnecessárias.
3. Arraste uma caixa ao redor do **número** de Diferença m² do lote, depois da construção. Inclua o espaço do sinal negativo mesmo se o valor atual for positivo. Deixe margem de alguns pixels e exclua rótulos, bordas e unidades. Amplie com + e use as barras de rolagem para ajustar a posição. A seleção aceita caixas entre 12×7 e 480×120 pixels.
4. Recomenda-se marcar **Conferir também a região do código do imóvel**. Selecione só o identificador estável. Não inclua cursor, relógio ou controles animados. Clique em **Salvar e ler**.
5. Confira os quatro modelos. O primeiro texto compatível do projeto tem preferência. Na ausência de modelo, o Janus usa exemplos genéricos. Altere conforme o manual municipal e mantenha um único {X} no lugar da área. A substituição usa o valor absoluto. Revise os critérios de aferição, tolerância e homologação antes de usar qualquer texto.
6. Use **Ler agora** para cada novo imóvel. Se desejar, habilite a leitura ao escolher uma divergência compatível. O texto original deve conter {X}, identificar área do lote ou área construída/edificada e indicar aumento ou redução de forma inequívoca. O atalho abre a revisão do texto escolhido e só aceita o sinal correspondente. Modelos fora desse padrão seguem o fluxo habitual do Janus. Recalibrar desativa a opção até nova escolha.
7. Confira os recortes, o sinal, a opção Aferir, o cadastro e o texto. Corrija manualmente se necessário. Confirme e copie a divergência desejada. O Vision usa a área de transferência mesmo em modo de colagem automática. Verifique o destino e cole com Ctrl+V.

## Segurança de uso

A leitura é sob demanda. Após calibrar, a captura busca somente as regiões salvas. O OCR local usa três limiares de contraste. Valores zero, incompletos, ilegíveis ou conflitantes exigem revisão. A leitura expira em 90 segundos. Antes de copiar ao vivo, o Janus compara os pixels atuais com os recortes iniciais. Uma mudança bloqueia a cópia. A região de referência compara imagens, sem interpretar o código. Não há detecção automática de Aferir nem garantia de identificar outro imóvel com recortes idênticos. Recalibre ao mover ou redimensionar o GeoSystem, mudar escala, fonte, posição dos monitores ou resolução. A captura requer Windows com a tela visível e não funciona em janelas minimizadas. O monitor de calibração está limitado a 17 milhões de pixels.

**Testar imagem** aceita PNG, JPEG e WebP. Use uma captura estática para praticar. Esse modo não altera a calibração ao vivo e não consulta novamente a tela ao copiar. Imagens são processadas em memória. O Janus não armazena capturas nem as envia ao provedor de IA. O texto copiado fica sujeito às configurações da área de transferência do Windows.

## Desenvolvimento

Os scripts predev e prebuild copiam o worker, WebAssembly e dados de reconhecimento instalados por npm ci. Use npm run build antes de compilar diretamente com Cargo. public/vision é gerado e ignorado no Git. O executável do Tauri incorpora os arquivos. O comando Rust vision_capture usa GDI e devolve os limites do monitor e os pixels RGBA via IPC binário. Revalide no Windows com escala 100%, 125% e 150%, inclusive segundo monitor, troca de imóvel e projeto e atalho global. A captura nativa ainda requer validação em Windows real.
