<script lang="ts">
  import ChatAnswer from '../ai/ChatAnswer.svelte';
  import { tick } from 'svelte';
  import Button from '../../components/common/Button.svelte';
  import Loading from '../../components/feedback/Loading.svelte';
  import { projectLabel } from '../../models/project-ui.mjs';
  import { buildOperationalContext, CHAT_QUICK_PROMPTS, sendAiMessage } from './ai';
  import { APP_VERSION, SECTORS } from '../../app/config';
  import {
    activeCity,
    activeGuidance,
    aiBusy,
    chatHistories,
    chatOpen,
    connectedAgent,
    prefs,
    radialShown,
    reactMascot,
    setMascotActivity
  } from '../../app/state';
  import { closeChat, openSettings } from '../../app/navigation';
  import { Sound } from '../avatar/sound';

  let question = $state('');
  let connectionNotice = $state('');
  let partial = $state('');
  let streamingCity = $state('');
  let includeContext = $state(true);
  let transcriptEl: HTMLDivElement | undefined = $state();

  let messages = $derived($chatHistories[$prefs.city] ?? []);
  let sectorLabel = $derived(SECTORS.find((s) => s.id === $prefs.sector)?.label ?? '');
  let hasProjectData = $derived(
    Boolean($activeCity.items.length || $activeGuidance.parameters.length || $activeCity.documentText?.trim())
  );

  async function scrollBottom() {
    await tick();
    if (transcriptEl) transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function clearConversation() {
    if ($aiBusy) return;
    Sound.play('clear');
    reactMascot('happy');
    chatHistories.update((map) => ({ ...map, [$prefs.city]: [] }));
  }

  import { answerHelpQuestion, loadActiveHelpArticles } from '../ajuda/ajuda.mjs';

  async function handleSend(overrideText?: string) {
    if ($aiBusy) return;
    const text = (overrideText ?? question).trim();
    if (!text) return;

    const cityId = $prefs.city;
    const prevList = $chatHistories[cityId] ?? [];

    // When Ajuda plugin is active and no external LLM is connected (or user asks with /ajuda),
    // automatically hunt through the guides & examples and return the answer immediately!
    if ($prefs.showAjuda && (!$connectedAgent || /^\/ajuda\b/i.test(text))) {
      const cleanQuery = text.replace(/^\/ajuda\s*/i, '').trim() || text;
      question = '';
      aiBusy.set(true);
      setMascotActivity('thinking', 'send');
      chatHistories.update((map) => ({
        ...map,
        [cityId]: [...(map[cityId] ?? []), { role: 'user', text }]
      }));
      await scrollBottom();
      try {
        const { articles } = await loadActiveHelpArticles();
        const hit = answerHelpQuestion(articles, cleanQuery);
        const reply =
          hit.found && hit.primary
            ? `### ${hit.primary.title}\n\n${hit.answerParagraphs.join('\n\n')}${
                hit.related.length > 1
                  ? `\n\n**Tópicos relacionados na Ajuda:** ${hit.related
                      .slice(1)
                      .map((r: { title: string }) => r.title)
                      .join(' · ')}`
                  : ''
              }`
            : 'Não encontrei um caso direto nos exemplos da **Ajuda** com esses termos. Abra o menu **Ajuda** para explorar por categoria ou conecte um provedor de IA.';
        chatHistories.update((map) => ({
          ...map,
          [cityId]: [...(map[cityId] ?? []), { role: 'assistant', text: reply }]
        }));
        reactMascot('respond', 'response');
      } finally {
        aiBusy.set(false);
        setMascotActivity($chatOpen ? 'listening' : 'idle');
        await scrollBottom();
      }
      return;
    }

    if (!$connectedAgent) {
      await closeChat();
      openSettings('agent');
      return;
    }

    connectionNotice = '';
    const started = performance.now();
    let firstMs = 0;
    let received = '';
    let frame = 0;
    partial = '';
    streamingCity = cityId;
    function onDelta(part: string) {
      if (!received) firstMs = Math.round(performance.now() - started);
      received += part;
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        const el = transcriptEl;
        const follow = el && el.scrollHeight - el.scrollTop - el.clientHeight < 85;
        partial = received;
        if (follow) void scrollBottom();
      });
    }
    const simple = /^(oi|olá|ola|bom dia|boa tarde|boa noite|teste|testando|obrigad[oa]|valeu)[.!?\s]*$/i.test(text);
    let helpSnippet = '';
    if ($prefs.showAjuda && !simple) {
      try {
        const { articles } = await loadActiveHelpArticles();
        const hit = answerHelpQuestion(articles, text);
        if (hit.found && hit.primary) {
          helpSnippet = `${hit.primary.title}: ${hit.answerParagraphs.join(' ')}`;
        }
      } catch {
        /* Optional enrichment */
      }
    }
    const baseRef = includeContext && !simple
      ? buildOperationalContext({
          city: $activeCity,
          projectDisplayName: projectLabel($activeCity.name),
          guidance: $activeGuidance,
          sector: $prefs.sector,
          question: text
        })
      : undefined;
    const reference =
      baseRef && helpSnippet
        ? { ...baseRef, exemploPraticoAjuda: helpSnippet }
        : helpSnippet
          ? { exemploPraticoAjuda: helpSnippet }
          : baseRef;

    question = '';
    aiBusy.set(true);
    setMascotActivity('thinking', 'send');
    chatHistories.update((map) => ({
      ...map,
      [cityId]: [...(map[cityId] ?? []), { role: 'user', text }]
    }));
    await scrollBottom();

    try {
      const answer = await sendAiMessage(text, simple ? [] : prevList, reference, $prefs.geminiModel,
          $connectedAgent.provider === 'gemini' ? onDelta : undefined, notice => { connectionNotice = notice;  });
      chatHistories.update((map) => ({
        ...map,
        [cityId]: [...(map[cityId] ?? []), { role: 'assistant', text: answer }]
      }));
      reactMascot('respond', 'response');
    } catch (e) {
      chatHistories.update((map) => ({
        ...map,
        [cityId]: [...(map[cityId] ?? []), { role: 'error', text: String(e) }]
      }));
      reactMascot('glitch', 'glitch');
    } finally {
      if (frame) cancelAnimationFrame(frame);
      partial = '';
      streamingCity = '';
      connectionNotice = '';
      aiBusy.set(false);
      setMascotActivity($chatOpen ? 'listening' : 'idle');
      await scrollBottom();
      document.getElementById('ai-question')?.focus();
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  }
</script>

<section id="janus-chat" class="janus-chat" aria-label="Chat do Janus">
  <div class="chat-toolbar">
    <Button
      id="close-chat"
      variant="secondary"
      aria-label={$radialShown ? 'Voltar ao menu circular' : 'Voltar ao painel'}
      onclick={() => void closeChat()}
    >
      {$radialShown ? '← Menu circular' : '← Voltar ao painel'}
    </Button>
    <Button
      id="clear-chat"
      variant="ghost"
      disabled={$aiBusy || !messages.length}
      title={$prefs.showHelp ? 'Limpar conversa deste projeto' : undefined}
      onclick={clearConversation}
    >
      Limpar conversa
    </Button>
  </div>

  <div class="chat-intro">
    <div class="speech-bubble">
      <strong>Converse com o Janus</strong>
      <span>
        {#if hasProjectData && includeContext}
          Lendo {projectLabel($activeCity.name)} · {$activeCity.items.length} divergência(s){sectorLabel ? ` · ${sectorLabel}` : ''}
        {:else if sectorLabel}
          Assistente contextualizado · Setor: {sectorLabel}
        {:else}
          Importe um PDF ou cadastre um projeto para respostas contextualizadas.
        {/if}
      </span>
    </div>
  </div>

  <div bind:this={transcriptEl} id="chat-transcript" class="chat-transcript" role="log" aria-label="Conversa" aria-live="polite">
    {#if !messages.length}
      <div class="chat-welcome">
        <h3>Em que posso ajudar no serviço?</h3>
        <p class="small">
          {#if hasProjectData}
            Estou lendo as divergências, parâmetros e orientações de <strong>{projectLabel($activeCity.name)}</strong>.
            Pergunte qual texto usar, compare critérios ou tire dúvidas técnicas.
          {:else}
            Cadastre um projeto ou importe o PDF de divergências para que eu responda com base nas regras oficiais do serviço.
          {/if}
        </p>

        {#if $connectedAgent}
          <div class="chat-quick-prompts" aria-label="Sugestões rápidas">
            {#each CHAT_QUICK_PROMPTS as prompt (prompt)}
              <button type="button" class="chat-quick-chip" onclick={() => void handleSend(prompt)}>
                {prompt}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    {#if !$connectedAgent}
      <div style="text-align:center;margin-bottom:12px;">
        <p class="small" style="margin-bottom:8px;">
          {$prefs.showAjuda
            ? 'Plugin Ajuda ativo: pergunte abaixo para buscar nos exemplos locais, ou conecte uma chave de IA para respostas generativas.'
            : 'Conecte sua chave API (Gemini, OpenAI, Claude ou compatível) para ativar o assistente contextualizado.'}
        </p>
        <Button
          id="chat-connect"
          variant="secondary"
          onclick={async () => {
            await closeChat();
            openSettings('agent');
          }}
        >
          Conectar agente IA
        </Button>
      </div>
    {/if}

    {#each messages as msg, i (i)}
      <div class={`chat-message chat-message-${msg.role} animate-fade-up`}>
        <span class="chat-author">
          {msg.role === 'user' ? 'Você' : msg.role === 'error' ? 'Não foi possível responder' : 'Janus'}
        </span>
        {#if msg.role === 'assistant'}<ChatAnswer text={msg.text} />{:else}<p>{msg.text}</p>{/if}
      </div>
    {/each}

    {#if partial && streamingCity === $prefs.city}
          <div class="chat-message chat-message-assistant" aria-busy="true">
            <span class="chat-author">Janus · respondendo…</span>
            <ChatAnswer text={partial} />
          </div>
        {:else if $aiBusy}
          {#if connectionNotice && streamingCity === $prefs.city}<div role="status" class="small">{connectionNotice}</div>{/if}
      <Loading label="Janus está analisando o projeto" />
    {/if}
  </div>

  <div class="chat-compose">
    <label class="field-label" style="margin:0" for="ai-question">SUA MENSAGEM</label>
    <textarea
      id="ai-question"
      rows="2"
      maxlength="10000"
      placeholder="Ex.: Qual divergência aplicar para edificação não averbada?"
      bind:value={question}
      onkeydown={handleKeydown}
    ></textarea>
    <div class="chat-compose-actions">
      <small data-help class="small" style="margin:0">Enter envia · Shift + Enter pula linha</small>
      <Button
        id="ask-ai"
        variant="primary"
        style="width:auto;padding:7px 14px;"
        disabled={(!$connectedAgent && !$prefs.showAjuda) || $aiBusy}
        onclick={() => void handleSend()}
      >
        Enviar ↑
      </Button>
    </div>
  </div>

  <label class="chat-context">
    <input type="checkbox" bind:checked={includeContext} />
    Ler divergências, parâmetros, PDF e setor do projeto ativo
  </label>

  <p class="chat-privacy">
    Ao enviar, sua mensagem, as últimas mensagens e o contexto marcado acima são enviados apenas ao provedor de IA configurado.
  </p>
  <span class="small" style="text-align:center;margin:0;">Janus {APP_VERSION}</span>
</section>

<style>
  .chat-quick-prompts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 10px;
  }

  .chat-quick-chip {
    text-align: left;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-card);
    border: 1px solid var(--border-control);
    color: var(--accent);
    font-size: 10.5px;
    line-height: 1.4;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .chat-quick-chip:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
</style>
