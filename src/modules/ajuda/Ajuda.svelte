<script lang="ts">
  import { onMount } from 'svelte';
  import { showPage } from '../../app/navigation';
  import { notify, prefs, reactMascot } from '../../app/state';
  import { storage, validate } from '../oficina/guide.mjs';
  import {
    answerHelpQuestion,
    BUILTIN_HELP_CARDS,
    filterHelpArticles,
    HELP_CATEGORIES,
    loadActiveHelpArticles,
    prepareHelpArticles
  } from './ajuda.mjs';

  type HelpArticle = {
    id: string;
    title: string;
    category: string;
    categoryName: string;
    text: string;
    paragraphs: string[];
    images: string[];
  };

  const QUICK_DOUBTS = [
    'Quando beiral ou telheiro entra na área?',
    'Piscina descoberta conta como construção?',
    'Edificação pegando dois lotes',
    'Como identificar demolição ou ruína?',
    'Contagem de pavimentos e subsolo'
  ];

  let articles = $state.raw<HelpArticle[]>(prepareHelpArticles(BUILTIN_HELP_CARDS, {}) as HelpArticle[]);
  let hasCustomBase = $state(false);
  let busy = $state(true);
  let baseMenuOpen = $state(false);
  let statusMsg = $state('');

  let question = $state('');
  let submittedQuestion = $state('');
  let activeCategory = $state('all');
  let onlyImages = $state(false);
  let limit = $state(36);

  let selectedArticle = $state<HelpArticle | null>(null);
  let zoomImage = $state('');
  let zoomLarge = $state(false);
  let zoomDialog: HTMLDialogElement | undefined = $state();
  let baseFileInput: HTMLInputElement | undefined = $state();

  let hasAnyIllustrated = $derived(articles.some((a) => a.images.length > 0));

  let filteredList = $derived(
    filterHelpArticles(articles, question, activeCategory, onlyImages) as HelpArticle[]
  );

  let instantAnswer = $derived(
    submittedQuestion.trim()
      ? (answerHelpQuestion(articles, submittedQuestion) as {
          found: boolean;
          answerParagraphs: string[];
          primary: HelpArticle | null;
          related: HelpArticle[];
        })
      : null
  );

  let relatedInReader = $derived(
    selectedArticle
      ? articles
          .filter((a) => a.id !== selectedArticle!.id && a.category === selectedArticle!.category)
          .slice(0, 3)
      : []
  );

  let categoryCounts = $derived(
    Object.fromEntries(
      HELP_CATEGORIES.map((cat) => [
        cat.id,
        cat.id === 'all' ? articles.length : articles.filter((a) => a.category === cat.id).length
      ])
    )
  );

  onMount(async () => {
    try {
      const loaded = await loadActiveHelpArticles();
      articles = loaded.articles as HelpArticle[];
      hasCustomBase = loaded.hasCustomBase;
    } finally {
      busy = false;
    }
  });

  function askQuestion(customText?: string) {
    const q = (customText ?? question).trim();
    if (customText !== undefined) question = customText;
    submittedQuestion = q;
    selectedArticle = null;
    limit = 36;
    if (q) {
      reactMascot('idea', 'idea');
    }
  }

  function clearQuestion() {
    question = '';
    submittedQuestion = '';
    limit = 36;
  }

  function openArticle(article: HelpArticle) {
    selectedArticle = article;
    reactMascot('curious', 'open');
  }

  function openZoom(src: string) {
    zoomImage = src;
    zoomLarge = false;
    zoomDialog?.showModal();
  }

  async function handleBaseImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    busy = true;
    statusMsg = '';
    try {
      if (file.size > 40 * 1024 * 1024) {
        throw Error('Escolha um arquivo .janusbase de até 40 MB.');
      }
      const bytes = await file.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes);
      }
      const validated = validate(JSON.parse(text));
      await storage('put', validated);
      const reloaded = await loadActiveHelpArticles();
      articles = reloaded.articles as HelpArticle[];
      hasCustomBase = reloaded.hasCustomBase;
      selectedArticle = null;
      baseMenuOpen = false;
      statusMsg = 'Acervo de exemplos atualizado com sucesso.';
      notify('Acervo de Ajuda atualizado!');
      reactMascot('proud', 'connected');
    } catch (err) {
      statusMsg =
        err instanceof SyntaxError
          ? 'Selecione um arquivo .janusbase válido.'
          : String(err instanceof Error ? err.message : err);
      notify(statusMsg, true);
    } finally {
      busy = false;
    }
  }

  async function handleRemoveBase() {
    busy = true;
    statusMsg = '';
    try {
      await storage('delete');
      const reloaded = await loadActiveHelpArticles();
      articles = reloaded.articles as HelpArticle[];
      hasCustomBase = false;
      onlyImages = false;
      selectedArticle = null;
      baseMenuOpen = false;
      statusMsg = 'Base importada removida. Exibindo exemplos integrados.';
      notify('Base personalizada removida.');
    } catch {
      statusMsg = 'Não foi possível remover a base local.';
    } finally {
      busy = false;
    }
  }
</script>

<section class="ajuda-page" aria-label="Central de Ajuda e Exemplos">
  <!-- Clean Top Bar -->
  <header class="ajuda-header">
    <div class="ajuda-header-left">
      {#if selectedArticle}
        <button type="button" class="ajuda-back-btn" onclick={() => (selectedArticle = null)}>
          ← Tópicos
        </button>
      {:else}
        <button type="button" class="ajuda-back-btn" onclick={() => showPage('divergences')}>
          ← Voltar
        </button>
      {/if}
      <div class="ajuda-title-group">
        <h2>Ajuda</h2>
        <span>{articles.length} casos e exemplos práticos</span>
      </div>
    </div>

    <div class="ajuda-header-actions">
      <button
        type="button"
        class={['ajuda-gear-btn', baseMenuOpen && 'active']}
        title="Gerenciar acervo de exemplos (.janusbase)"
        onclick={() => (baseMenuOpen = !baseMenuOpen)}
      >
        Acervo {hasCustomBase ? '✓' : '+'}
      </button>
      <input
        hidden
        type="file"
        accept=".janusbase"
        bind:this={baseFileInput}
        onchange={(e) => void handleBaseImport(e)}
      />
    </div>
  </header>

  {#if baseMenuOpen}
    <div class="ajuda-base-drawer animate-fade-up">
      <div class="ajuda-base-copy">
        <strong>Acervo local de casos ilustrados</strong>
        <small>
          {hasCustomBase
            ? 'Acervo ilustrado carregado neste computador.'
            : 'Importe o arquivo .janusbase para incluir casos ilustrados adicionais.'}
        </small>
      </div>
      <div class="ajuda-base-btns">
        <button type="button" class="ajuda-primary-sm" disabled={busy} onclick={() => baseFileInput?.click()}>
          {hasCustomBase ? 'Atualizar .janusbase' : 'Importar .janusbase'}
        </button>
        {#if hasCustomBase}
          <button type="button" class="ajuda-ghost-sm" disabled={busy} onclick={() => void handleRemoveBase()}>
            Remover
          </button>
        {/if}
      </div>
    </div>
  {/if}

  {#if statusMsg}
    <p class="ajuda-status" role="status">{statusMsg}</p>
  {/if}

  {#if selectedArticle}
    <!-- Distraction-free Fluid Reader View -->
    <article class="ajuda-reader animate-fade-up">
      <div class="reader-top-meta">
        <span class="cat-badge">{selectedArticle.categoryName}</span>
        {#if selectedArticle.images.length > 0}
          <span class="img-count-pill">{selectedArticle.images.length} exemplo(s) visual(is)</span>
        {/if}
      </div>

      <h3 class="reader-heading">{selectedArticle.title}</h3>

      <div class="reader-prose">
        {#each selectedArticle.paragraphs as paragraph, pi (pi)}
          <p>{paragraph}</p>
        {/each}
      </div>

      {#if selectedArticle.images.length > 0}
        <div class="reader-gallery">
          {#each selectedArticle.images as imgSrc, ii (ii)}
            <button
              type="button"
              class="reader-photo-card"
              onclick={() => openZoom(imgSrc)}
            >
              <img loading="lazy" src={imgSrc} alt={`Exemplo visual ${ii + 1} — ${selectedArticle.title}`} />
              <span>Ampliar exemplo visual</span>
            </button>
          {/each}
        </div>
      {/if}

      {#if relatedInReader.length > 0}
        <div class="reader-related">
          <span class="field-label" style="margin:0 0 6px;">VEJA TAMBÉM NESTA CATEGORIA</span>
          <div class="related-grid">
            {#each relatedInReader as rel (rel.id)}
              <button type="button" class="related-item" onclick={() => openArticle(rel)}>
                <span>{rel.title}</span>
                <i aria-hidden="true">Ler →</i>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </article>
  {:else}
    <!-- Ask & Automatic Doubt Hunting Box -->
    <form
      class="ajuda-ask-card"
      onsubmit={(e) => {
        e.preventDefault();
        askQuestion();
      }}
    >
      <div class="ajuda-ask-row">
        <span class="ask-icon" aria-hidden="true">?</span>
        <input
          type="search"
          placeholder="Qual a sua dúvida? Ex.: Como medir beiral, piscina ou demolição?"
          aria-label="Pergunte sua dúvida na Ajuda"
          bind:value={question}
          oninput={() => {
            limit = 36;
            if (!question.trim()) submittedQuestion = '';
          }}
        />
        {#if question.trim()}
          <button type="button" class="ask-clear-btn" aria-label="Limpar busca" onclick={clearQuestion}>
            ×
          </button>
        {/if}
        <button type="submit" class="ask-submit-btn">Perguntar</button>
      </div>

      {#if $prefs.showHelp && !submittedQuestion}
        <div class="quick-doubts-row">
          {#each QUICK_DOUBTS as sample (sample)}
            <button type="button" class="quick-doubt-chip" onclick={() => askQuestion(sample)}>
              {sample}
            </button>
          {/each}
        </div>
      {/if}
    </form>

    <!-- Instant Automatic Answer Card -->
    {#if instantAnswer}
      <section class="instant-answer-card animate-fade-up" aria-live="polite">
        {#if instantAnswer.found && instantAnswer.primary}
          <div class="instant-answer-head">
            <span class="instant-tag">Resposta encontrada</span>
            <span class="cat-badge">{instantAnswer.primary.categoryName}</span>
          </div>
          <h4>{instantAnswer.primary.title}</h4>
          <div class="instant-paragraphs">
            {#each instantAnswer.answerParagraphs as para, idx (idx)}
              <p>{para}</p>
            {/each}
          </div>
          {#if instantAnswer.primary.images.length > 0}
            <div class="instant-thumbs">
              {#each instantAnswer.primary.images.slice(0, 2) as thumb, ti (ti)}
                <button type="button" class="instant-thumb-btn" onclick={() => openZoom(thumb)}>
                  <img loading="lazy" src={thumb} alt={instantAnswer.primary.title} />
                </button>
              {/each}
            </div>
          {/if}
          <div class="instant-actions">
            <button
              type="button"
              class="ajuda-primary-sm"
              onclick={() => openArticle(instantAnswer.primary!)}
            >
              Ler explicação completa →
            </button>
            {#if instantAnswer.related.length > 1}
              {#each instantAnswer.related.slice(1, 3) as rel (rel.id)}
                <button type="button" class="ajuda-ghost-sm" onclick={() => openArticle(rel)}>
                  {rel.title}
                </button>
              {/each}
            {/if}
          </div>
        {:else}
          <p class="instant-empty">
            Não encontrei um caso exato com esses termos. Tente palavras mais simples como
            <b>cobertura</b>, <b>lote</b>, <b>pavimento</b>, <b>demolição</b> ou explore as categorias abaixo.
          </p>
        {/if}
      </section>
    {/if}

    <!-- Category Filter Bar -->
    <div class="ajuda-categories" role="tablist" aria-label="Categorias de ajuda">
      {#each HELP_CATEGORIES as cat (cat.id)}
        {#if cat.id === 'all' || (categoryCounts[cat.id] ?? 0) > 0}
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === cat.id}
            class={['ajuda-cat-pill', activeCategory === cat.id && 'active']}
            onclick={() => {
              activeCategory = cat.id;
              limit = 36;
            }}
          >
            <span>{cat.label}</span>
            <small>{categoryCounts[cat.id] ?? 0}</small>
          </button>
        {/if}
      {/each}

      {#if hasAnyIllustrated}
        <button
          type="button"
          class={['ajuda-cat-pill illustrated', onlyImages && 'active']}
          onclick={() => {
            onlyImages = !onlyImages;
            limit = 36;
          }}
        >
          <span>Com imagens</span>
        </button>
      {/if}
    </div>

    <!-- Clean Topic Cards List (only topic name + category + click to read) -->
    <div class="ajuda-list">
      {#if busy}
        <p class="ajuda-empty">Carregando exemplos…</p>
      {:else if filteredList.length === 0}
        <p class="ajuda-empty">
          Nenhum exemplo nesta categoria com o filtro atual.
        </p>
      {:else}
        {#each filteredList.slice(0, limit) as topic (topic.id)}
          <button
            type="button"
            class="ajuda-topic-card"
            onclick={() => openArticle(topic)}
          >
            <div class="topic-card-main">
              <div class="topic-card-badges">
                <span class="cat-badge">{topic.categoryName}</span>
                {#if topic.images.length > 0}
                  <span class="img-indicator">Exemplo visual</span>
                {/if}
              </div>
              <strong class="topic-card-title">{topic.title}</strong>
            </div>
            <span class="topic-read-cta">Ler →</span>
          </button>
        {/each}

        {#if filteredList.length > limit}
          <button type="button" class="ajuda-more-btn" onclick={() => (limit += 36)}>
            Ver mais tópicos ({filteredList.length - limit} restantes)
          </button>
        {/if}
      {/if}
    </div>
  {/if}

  <dialog class="ajuda-zoom-dialog" bind:this={zoomDialog} onclose={() => (zoomImage = '')}>
    <div class="zoom-bar">
      <button type="button" class="ajuda-back-btn" onclick={() => zoomDialog?.close()}>Fechar</button>
      <button type="button" class="ajuda-ghost-sm" onclick={() => (zoomLarge = !zoomLarge)}>
        {zoomLarge ? 'Ajustar à tela' : 'Tamanho real'}
      </button>
    </div>
    {#if zoomImage}
      <div class="zoom-viewport">
        <img class={[zoomLarge && 'is-large']} src={zoomImage} alt="Exemplo ampliado" />
      </div>
    {/if}
  </dialog>
</section>

<style>
  .ajuda-page {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    gap: 10px;
    padding: 6px 2px 12px 0;
    color: var(--ink-primary);
  }

  .ajuda-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .ajuda-header-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ajuda-title-group {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ajuda-title-group h2 {
    margin: 0;
    font-size: 16px;
    line-height: 1.2;
  }

  .ajuda-title-group span {
    font-size: 10px;
    color: var(--ink-muted);
  }

  .ajuda-back-btn,
  .ajuda-gear-btn,
  .ajuda-ghost-sm {
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    font-size: 11px;
    font-weight: 600;
    transition: border-color 0.16s ease, background 0.16s ease;
  }

  .ajuda-back-btn:hover,
  .ajuda-gear-btn:hover,
  .ajuda-ghost-sm:hover {
    border-color: var(--accent);
    background: var(--surface-control-hover);
  }

  .ajuda-gear-btn.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .ajuda-primary-sm {
    padding: 6px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 700;
    transition: background 0.16s ease, transform 0.14s ease;
  }

  .ajuda-primary-sm:hover:not(:disabled) {
    background: var(--accent-hover);
    transform: translateY(-1px);
  }

  .ajuda-base-drawer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-card);
    border: 1px solid var(--border-card);
    flex-shrink: 0;
  }

  .ajuda-base-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ajuda-base-copy strong {
    font-size: 11.5px;
  }

  .ajuda-base-copy small {
    font-size: 10px;
    color: var(--ink-muted);
  }

  .ajuda-base-btns {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .ajuda-status {
    margin: 0;
    font-size: 10.5px;
    color: var(--accent);
    font-weight: 600;
  }

  .ajuda-ask-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 11px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    flex-shrink: 0;
  }

  .ajuda-ask-row {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .ask-icon {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 12px;
    font-weight: 800;
    flex-shrink: 0;
  }

  .ajuda-ask-row input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    font-size: 11.5px;
  }

  .ask-clear-btn {
    width: 24px;
    height: 24px;
    border-radius: var(--radius-xs);
    color: var(--ink-muted);
    font-size: 16px;
    display: grid;
    place-items: center;
  }

  .ask-submit-btn {
    padding: 8px 13px;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
  }

  .ask-submit-btn:hover {
    background: var(--accent-hover);
  }

  .quick-doubts-row {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .quick-doubt-chip {
    font-size: 10px;
    padding: 4px 8px;
    border-radius: var(--radius-pill);
    background: var(--surface-card);
    border: 1px solid var(--border-subtle);
    color: var(--ink-secondary);
    transition: border-color 0.15s ease, color 0.15s ease;
  }

  .quick-doubt-chip:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .instant-answer-card {
    padding: 12px 13px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1.5px solid var(--border-accent);
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
  }

  .instant-answer-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .instant-tag {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: rgba(60, 110, 89, 0.15);
    color: var(--success);
  }

  .instant-answer-card h4 {
    margin: 0;
    font-size: 13px;
    color: var(--ink-primary);
  }

  .instant-paragraphs p {
    margin: 0 0 6px;
    font-size: 11.5px;
    line-height: 1.58;
    color: var(--ink-secondary);
  }

  .instant-paragraphs p:last-child {
    margin-bottom: 0;
  }

  .instant-thumbs {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .instant-thumb-btn {
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    overflow: hidden;
    max-width: 150px;
  }

  .instant-thumb-btn img {
    display: block;
    width: 100%;
    height: 78px;
    object-fit: cover;
  }

  .instant-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
  }

  .instant-empty {
    margin: 0;
    font-size: 11.5px;
    color: var(--ink-secondary);
    line-height: 1.5;
  }

  .ajuda-categories {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding: 2px 2px 4px;
    flex-shrink: 0;
  }

  .ajuda-cat-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 10px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 10.5px;
    font-weight: 600;
    white-space: nowrap;
    transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
  }

  .ajuda-cat-pill small {
    font-size: 9.5px;
    opacity: 0.78;
  }

  .ajuda-cat-pill.active {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  .cat-badge {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .img-indicator,
  .img-count-pill {
    font-size: 9.5px;
    font-weight: 650;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background: var(--surface-muted);
    color: var(--ink-secondary);
  }

  .ajuda-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 4px;
  }

  .ajuda-topic-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    text-align: left;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card);
    transition: border-color 0.18s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease;
  }

  .ajuda-topic-card:hover {
    border-color: var(--border-accent);
    transform: translateY(-1px);
    box-shadow: 0 4px 14px rgba(10, 22, 32, 0.06);
  }

  .topic-card-main {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .topic-card-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .topic-card-title {
    font-size: 12.5px;
    line-height: 1.38;
    color: var(--ink-primary);
  }

  .topic-read-cta {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    white-space: nowrap;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-control);
    flex-shrink: 0;
  }

  .ajuda-topic-card:hover .topic-read-cta {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .ajuda-more-btn {
    padding: 9px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--accent);
    font-size: 11px;
    font-weight: 700;
    text-align: center;
  }

  .ajuda-empty {
    margin: 18px 0;
    text-align: center;
    font-size: 11.5px;
    color: var(--ink-muted);
  }

  /* Fluid Article Reader */
  .ajuda-reader {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 18px;
    border-radius: var(--radius-lg);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    display: flex;
    flex-direction: column;
    gap: 14px;
    user-select: text;
  }

  .reader-top-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .reader-heading {
    margin: 0;
    font-size: 17px;
    line-height: 1.32;
    color: var(--ink-primary);
    letter-spacing: -0.015em;
  }

  .reader-prose {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .reader-prose p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.72;
    color: var(--ink-primary);
  }

  .reader-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px;
    margin-top: 4px;
  }

  .reader-photo-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card);
    text-align: center;
  }

  .reader-photo-card img {
    width: 100%;
    max-height: 220px;
    object-fit: contain;
    border-radius: var(--radius-xs);
  }

  .reader-photo-card span {
    font-size: 10.5px;
    font-weight: 650;
    color: var(--accent);
  }

  .reader-related {
    margin-top: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--border-subtle);
  }

  .related-grid {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .related-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card);
    text-align: left;
    font-size: 11.5px;
    font-weight: 600;
  }

  .related-item:hover {
    border-color: var(--accent);
  }

  .related-item i {
    font-style: normal;
    font-size: 10.5px;
    color: var(--accent);
    flex-shrink: 0;
  }

  .ajuda-zoom-dialog {
    width: 94vw;
    max-width: 1080px;
    margin: auto;
    padding: 12px;
    border-radius: var(--radius-modal);
    border: 1px solid var(--border-subtle);
    background: var(--surface-modal);
    color: var(--ink-primary);
  }

  .ajuda-zoom-dialog::backdrop {
    background: rgba(12, 22, 34, 0.76);
    backdrop-filter: blur(3px);
  }

  .zoom-bar {
    display: flex;
    gap: 8px;
    margin-bottom: 10px;
  }

  .zoom-viewport {
    max-height: 78vh;
    overflow: auto;
    border-radius: var(--radius-sm);
  }

  .zoom-viewport img {
    display: block;
    width: 100%;
    height: auto;
  }

  .zoom-viewport img.is-large {
    width: auto;
    max-width: none;
  }
</style>
