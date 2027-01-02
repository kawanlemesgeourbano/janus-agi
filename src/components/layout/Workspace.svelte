<script lang="ts">
  import Vision from '../../modules/vision/Vision.svelte';
  import Ajuda from '../../modules/ajuda/Ajuda.svelte';
  import { deactivateVision, formatDivergenceWithVision, visionActive, visionLive } from '../../modules/vision/monitor';
  import { activeCity as visionCity } from '../../app/state';
  import Oficina from '../../modules/oficina/Oficina.svelte';
  import { shortcutText } from '../../models/import-model.mjs';
  import { guidanceTokens } from '../../models/guidance-format.mjs';
  import { parameterLabel, projectLabel } from '../../models/project-ui.mjs';
  import { agentLabel } from '../../models/interaction-model.mjs';
  import { moveCategoryInItems } from '../../models/divergence-order.mjs';
  import Button from '../common/Button.svelte';
  import PluginsView from '../../modules/plugins/PluginsView.svelte';
  import { activePluginPanels } from '../../modules/plugins/registry';
  import { Sound } from '../../modules/avatar/sound';
  import { tauriService } from '../../services/tauri';
  import { APP_VERSION, type Item } from '../../app/config';
  import {
    activeCity,
    activeModal,
    activePage,
    botEngine,
    catalog,
    categoriesList,
    categoryFilter,
    chatOpen,
    chooseDivergenceItem,
    collapsedGroups,
    configureAppShortcuts,
    connectedAgent,
    copyOrPasteText,
    currentGreeting,
    filledParameters,
    getCategoryNote,
    getGroupShortcut,
    groupedVisibleDivergences,
    groups,
    guidanceMenuData,
    janusAiStatus,
    keyIssues,
    notify,
    prefs,
    projectEditorMode,
    query,
    radialLayout,
    reactMascot,
    saveActiveProjectItems,
    searchOpen,
    searchOverride,
    setAllGroupsCollapsed,
    setMascotActivity,
    shortcutEditorTarget,
    toggleGroupCollapsed,
    updatePrefs
  } from '../../app/state';
  import {
    closeSearch,
    openChat,
    openSettings,
    resetProjectFilters,
    showPage,
    showRadial
  } from '../../app/navigation';

  let {
    onPluginOperate,
    onPluginImport,
    onJanusAiOperate,
    onModuleToggle,
    onModuleRemove
  }: {
    onPluginOperate: (action: 'install' | 'toggle' | 'remove', enabled?: boolean) => void;
    onPluginImport: (file: File) => void;
    onJanusAiOperate: (action: 'install' | 'toggle' | 'remove', enabled?: boolean) => void;
    onModuleToggle: (id: string, enabled: boolean) => void;
    onModuleRemove: (id: string) => void;
  } = $props();

  let quickAddOpen = $state(false);
  let quickAddCategoryMode = $state<'existing' | 'new'>('existing');
  let quickAddSelectedCategory = $state('');
  let quickAddNewCategory = $state('');
  let quickAddText = $state('');
  let organizeMode = $state(false);
  let dragGroupIndex = $state<number | null>(null);
  let dragOverGroupIndex = $state<number | null>(null);

  let allCollapsed = $derived(
    $groupedVisibleDivergences.length > 0 &&
      $groupedVisibleDivergences.every((g) => Boolean($collapsedGroups[g.id]))
  );

  let activeModulePanel = $derived(
    $activePage.startsWith('module:')
      ? $activePluginPanels.find((p) => `module:${p.id}` === $activePage) ?? null
      : null
  );

  let noActiveMenu = $derived(
    !$searchOverride &&
      $activePage !== 'plugins' &&
      !activeModulePanel &&
      !$prefs.showVision &&
      !$prefs.showDivergences &&
      !$prefs.showParameters &&
      !$prefs.showOficina &&
      !$prefs.showAjuda
  );

  function handleCityChange(e: Event) {
    const id = (e.currentTarget as HTMLSelectElement).value;
    updatePrefs((p) => {
      p.city = id;
    });
    resetProjectFilters();
    quickAddOpen = false;
    organizeMode = false;
    reactMascot('scanning', 'scan');
    void configureAppShortcuts();
  }

  function handleSearchInput(e: Event) {
    const prev = $query.trim();
    const next = (e.currentTarget as HTMLInputElement).value;
    query.set(next);
    if (next.trim() && !prev) {
      setMascotActivity('focused', 'focus');
    } else if (!next.trim() && prev && botEngine.getActivity() === 'focused') {
      setMascotActivity($chatOpen ? 'listening' : 'idle');
    }
  }

  function handleCategoryFilterChange(e: Event) {
    const val = (e.currentTarget as HTMLSelectElement).value;
    categoryFilter.set(val);
    reactMascot(val ? 'focused' : 'happy', val ? 'focus' : 'navigate');
  }

  function toggleCopyMode() {
    updatePrefs((p) => {
      p.copyMode = p.copyMode === 'paste' ? 'copy' : 'paste';
    });
    reactMascot('wink', 'toggle');
  }

  function openProjectModal(edit: boolean) {
    projectEditorMode.set({ edit });
    activeModal.set('project-editor');
    reactMascot('curious', 'open');
  }

  function openShortcutEditor(item: Item) {
    shortcutEditorTarget.set(item);
    activeModal.set('shortcut-editor');
    reactMascot('curious', 'open');
  }

  function openCategoryGuidance(name: string) {
    guidanceMenuData.set({ title: name, text: getCategoryNote(name) });
    activeModal.set('guidance-menu');
    reactMascot('idea', 'idea');
  }

  function openDocumentGuide() {
    activeModal.set('document-guide');
    reactMascot('idea', 'idea');
  }

  function openTeamCalls() {
    Sound.play('navigate');
    activeModal.set('team-call');
    reactMascot('wave', 'open');
  }

  function toggleQuickAdd() {
    quickAddOpen = !quickAddOpen;
    if (quickAddOpen) {
      if ($categoriesList.length > 0) {
        quickAddCategoryMode = 'existing';
        quickAddSelectedCategory = $categoryFilter || $categoriesList[0] || '';
      } else {
        quickAddCategoryMode = 'new';
      }
      quickAddNewCategory = '';
      quickAddText = '';
    }
    Sound.play('toggle');
  }

  async function submitQuickAddDivergence() {
    const category = (
      quickAddCategoryMode === 'new' || !$categoriesList.length
        ? quickAddNewCategory
        : quickAddSelectedCategory
    ).trim();
    const text = quickAddText.trim();
    if (!category || !text) {
      notify('Informe a categoria e o texto da divergência.', true);
      return;
    }
    const newItem: Item = {
      key: `custom-${Date.now()}`,
      category,
      text
    };
    // Insert right after the last item of the same category if it exists, otherwise at the end
    const currentItems = [...$activeCity.items];
    let lastSameCatIdx = -1;
    currentItems.forEach((it, idx) => {
      if (it.category === category) lastSameCatIdx = idx;
    });
    if (lastSameCatIdx >= 0) {
      currentItems.splice(lastSameCatIdx + 1, 0, newItem);
    } else {
      currentItems.push(newItem);
    }
    await saveActiveProjectItems(currentItems, `Divergência adicionada em "${category}".`);
    quickAddText = '';
    quickAddOpen = false;
    reactMascot('proud', 'save');
  }

  async function removeSingleDivergenceItem(itemKey: string) {
    const nextItems = $activeCity.items.filter((i) => i.key !== itemKey);
    await saveActiveProjectItems(nextItems, 'Divergência removida.');
    reactMascot('wink', 'toggle');
  }

  async function removeEntireDivergenceCategory(categoryName: string) {
    const nextItems = $activeCity.items.filter((i) => i.category !== categoryName);
    await saveActiveProjectItems(nextItems, `Categoria "${categoryName}" removida.`);
    reactMascot('wink', 'toggle');
  }

  async function reorderCategoryOnMainScreen(fromGroupIndex: number, toGroupIndex: number) {
    if (fromGroupIndex === toGroupIndex || toGroupIndex < 0 || toGroupIndex >= $groups.length) return;
    const nextItems = moveCategoryInItems($activeCity.items, fromGroupIndex, toGroupIndex, false) as Item[];
    await saveActiveProjectItems(nextItems);
    Sound.play('navigate');
  }

  function itemPosition(items: Item[], key: string): number {
    return items.findIndex((i) => i.key === key) + 1;
  }
</script>

<section class="workspace">
  {#if $radialLayout}
    <button type="button" id="radial-return" class="radial-return" onclick={() => void showRadial(false)}>
      ← Voltar ao menu circular
    </button>
  {/if}

  <!-- Narrow/Medium project selector, sector selector & tabs (Sidebar hosts these on wide viewports) -->
  {#if $activePage !== 'plugins'}
    {#if $activePage !== 'oficina' && $activePage !== 'vision' && $activePage !== 'ajuda'}
      <div class="mobile-only-controls">
        <div class="city-row">
          <label class="field-label" style="margin:0" for="city">PROJETO ATIVO</label>
          <button
            type="button"
            id="open-ai"
            class="local"
            title={$prefs.showHelp
              ? $connectedAgent
                ? `${$connectedAgent.provider} · ${$connectedAgent.model}`
                : 'Configurar agente IA'
              : undefined}
            onclick={() => openSettings('agent')}
          >
            <i></i>
            <span id="ai-badge">{$connectedAgent ? agentLabel($connectedAgent) : 'Local'}</span>
          </button>
        </div>

        <div class="city-select">
          <div class="project-select-wrap">
            <select
              id="city"
              aria-label="Projeto ativo"
              value={$prefs.city}
              disabled={!$catalog.length}
              onchange={handleCityChange}
            >
              {#if !$catalog.length}
                <option value="">Nenhum projeto cadastrado</option>
              {:else}
                {#each $catalog as item (item.id)}
                  <option value={item.id}>{projectLabel(item.name)}</option>
                {/each}
              {/if}
            </select>
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
          </div>
          <Button
            id="edit-city"
            variant="secondary"
            style="padding:0;width:34px;flex-shrink:0;"
            disabled={!$catalog.length}
            aria-label="Editar projeto ativo"
            title={$prefs.showHelp ? 'Editar projeto ativo' : undefined}
            onclick={() => openProjectModal(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="m15 4 5 5M4 20l4-1L20 7a2 2 0 0 0-5-5L3 14l-1 6z" />
            </svg>
          </Button>
          <Button
            id="add-city"
            variant="secondary"
            style="padding:0;width:34px;flex-shrink:0;font-size:19px;"
            aria-label="Adicionar projeto ou importar PDF"
            title={$prefs.showHelp ? 'Adicionar projeto ou importar PDF' : undefined}
            onclick={() => openProjectModal(false)}
          >
            +
          </Button>
        </div>
      </div>

      <div class="intro">
        <h2 id="greeting">{$currentGreeting.title}</h2>
        <p
          id="day-message"
          title={$prefs.showHelp
            ? $currentGreeting.isAi
              ? 'Recepção criada pelo seu agente IA'
              : 'Recepção local do Janus'
            : undefined}
        >
          {$currentGreeting.message}
        </p>
      </div>
    {/if}

    <nav class="tabs mobile-only-controls" aria-label="Menus do projeto">
      {#if $prefs.showVision}
        <button
          type="button"
          class={[$activePage === 'vision' && 'active']}
          onclick={() => showPage('vision')}
        >
          Vision {#if $visionActive}<span>ON</span>{/if}
        </button>
      {/if}
      {#if $prefs.showDivergences}
        <button
          id="all"
          type="button"
          class={[$activePage === 'divergences' && 'active']}
          onclick={() => {
            Sound.play('navigate');
            showPage('divergences');
          }}
        >
          Divergências <span id="all-count">{$groups.length}</span>
        </button>
      {/if}
      {#if $prefs.showParameters}
        <button
          id="parameters-tab"
          type="button"
          class={[$activePage === 'parameters' && 'active']}
          onclick={() => showPage('parameters')}
        >
          Parâmetros <span id="parameters-count">{$filledParameters.length}</span>
        </button>
      {/if}
      {#if $prefs.showOficina}
        <button type="button" class={[$activePage === 'oficina' && 'active']} onclick={() => showPage('oficina')}>
          Check
        </button>
      {/if}
      {#if $prefs.showAjuda}
        <button type="button" class={[$activePage === 'ajuda' && 'active']} onclick={() => showPage('ajuda')}>
          Ajuda
        </button>
      {/if}
      {#each $activePluginPanels as panel (panel.id)}
        <button
          type="button"
          class={[$activePage === `module:${panel.id}` && 'active']}
          onclick={() => showPage(`module:${panel.id}`)}
        >
          {panel.tabLabel} <span>{panel.items.length}</span>
        </button>
      {/each}
      {#if $janusAiStatus.enabled}
        <button type="button" onclick={() => void openChat()}>
          JanusAI <span>{$janusAiStatus.sidecar.running ? 'ON' : 'Geo'}</span>
        </button>
      {/if}
      <div class="project-tools">
        <button
          type="button"
          class="plugins-launch call-launch-btn"
          aria-label="Chamar colega de equipe"
          title={$prefs.showHelp ? 'Chamar Gerência, Atendimento Externo ou CQ' : undefined}
          onclick={openTeamCalls}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span>Chamar</span>
        </button>
        <button
          id="plugins-tab"
          type="button"
          class="plugins-launch"
          aria-label="Abrir Plugins+"
          onclick={() => showPage('plugins')}
        >
          <span class="plugins-launch-mark" aria-hidden="true">+</span>
          <span>Plugins+</span>
        </button>
        <Button
          id="settings"
          variant="secondary"
          class="settings-gear-btn"
          style="padding:0;width:29px;height:29px;background:var(--surface-control);border-color:var(--border-control);color:var(--accent);"
          aria-label="Abrir configurações"
          title={$prefs.showHelp ? 'Configurações' : undefined}
          onclick={() => openSettings('general')}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="m9.7 3-.5 2-1.5.9-2-.5-2.3 4 1.5 1.4v1.8L3.4 14l2.3 4 2-.5 1.5.9.5 2h4.6l.5-2 1.5-.9 2 .5 2.3-4-1.5-1.4v-1.8l1.5-1.4-2.3-4-2 .5-1.5-.9-.5-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </Button>
      </div>
    </nav>
  {/if}

  <!-- Page: Divergences -->
  {#if $activePage === 'divergences' && ($prefs.showDivergences || $searchOverride)}
    <section id="divergences-page" class="content-page">
      {#if $visionActive}
        <div class="vision-realtime-strip" role="status">
          <div class="vision-strip-readings">
            <span class="vision-strip-dot" aria-hidden="true"></span>
            <strong>Vision ativo</strong>
            <span class="vision-strip-chip">
              Lote: <b>{$visionLive.lotValue ? `${$visionLive.lotValue} m²` : $visionLive.lotZero ? '0,00 m²' : 'aguardando Vincular Cadastro…'}</b>
            </span>
            <span class="vision-strip-chip">
              Construção: <b>{$visionLive.builtValue ? `${$visionLive.builtValue} m²` : $visionLive.builtZero ? '0,00 m²' : 'aguardando…'}</b>
            </span>
          </div>
          <div class="vision-strip-actions">
            <button type="button" onclick={() => showPage('vision')}>Ajustar</button>
            <button type="button" class="strip-off" onclick={() => deactivateVision()}>Desativar</button>
          </div>
        </div>
      {/if}

      <div class="radial-div-toolbar" aria-label="Controles de divergências no menu circular">
        <div class="radial-div-row">
          <select
            aria-label="Projeto ativo no menu circular"
            value={$prefs.city}
            disabled={!$catalog.length}
            onchange={handleCityChange}
          >
            {#if !$catalog.length}
              <option value="">Sem projeto</option>
            {:else}
              {#each $catalog as item (item.id)}
                <option value={item.id}>{projectLabel(item.name)}</option>
              {/each}
            {/if}
          </select>
          <button
            type="button"
            class="radial-div-mini-btn"
            aria-label="Adicionar projeto ou importar PDF"
            title="Adicionar projeto"
            onclick={() => openProjectModal(false)}
          >
            +
          </button>
          <button
            type="button"
            class={['radial-div-mini-btn', $prefs.copyMode === 'paste' && 'active']}
            aria-label={$prefs.copyMode === 'paste' ? 'Modo colar ativo' : 'Modo copiar ativo'}
            title={$prefs.copyMode === 'paste' ? 'Colar (Ctrl+V)' : 'Copiar (Ctrl+C)'}
            onclick={toggleCopyMode}
          >
            {$prefs.copyMode === 'paste' ? 'V' : 'C'}
          </button>
          {#if $groupedVisibleDivergences.length > 0}
            <button
              type="button"
              class="radial-div-mini-btn"
              aria-label={allCollapsed ? 'Expandir grupos' : 'Recolher grupos'}
              title={allCollapsed ? 'Expandir grupos' : 'Recolher grupos'}
              onclick={() => setAllGroupsCollapsed(!allCollapsed)}
            >
              {allCollapsed ? '▾' : '▴'}
            </button>
          {/if}
        </div>
        <div class="radial-div-row">
          <input
            type="search"
            placeholder="Filtrar texto…"
            aria-label="Buscar divergências no menu circular"
            autocomplete="off"
            value={$query}
            oninput={handleSearchInput}
          />
          <select
            aria-label="Filtrar categoria no menu circular"
            value={$categoryFilter}
            onchange={handleCategoryFilterChange}
          >
            <option value="">Categorias</option>
            {#each $categoriesList as cat (cat)}
              <option value={cat}>{cat}</option>
            {/each}
          </select>
        </div>
      </div>

      {#if $searchOpen}
        <div class="search-box animate-fade-up" id="search-panel">
          <span aria-hidden="true">⌕</span>
          <input
            id="search"
            type="search"
            placeholder="Buscar por texto ou categoria…"
            aria-label="Buscar divergências"
            autocomplete="off"
            value={$query}
            oninput={handleSearchInput}
          />
          <kbd data-help>Ctrl Shift F</kbd>
          <Button variant="icon" style="width:24px;height:24px;font-size:17px;" aria-label="Fechar pesquisa" onclick={closeSearch}>
            ×
          </Button>
        </div>
      {/if}

      <div class="filter-row">
        <select
          id="category"
          aria-label="Filtrar categoria"
          value={$categoryFilter}
          onchange={handleCategoryFilterChange}
        >
          <option value="">Todas as categorias</option>
          {#each $categoriesList as cat (cat)}
            <option value={cat}>{cat}</option>
          {/each}
        </select>

        <div class="filter-actions">
          <button
            type="button"
            class={['fold-toggle-btn', quickAddOpen && 'active-tool-chip']}
            aria-label="Adicionar divergência na tela inicial"
            title={$prefs.showHelp ? 'Adicionar nova divergência neste projeto' : undefined}
            onclick={toggleQuickAdd}
          >
            <span>+ Divergência</span>
          </button>

          {#if $groups.length > 0}
            <button
              type="button"
              class={['fold-toggle-btn', organizeMode && 'active-tool-chip']}
              aria-label="Organizar ou remover divergências"
              title={$prefs.showHelp ? 'Arrastar para reordenar ou remover divergências' : undefined}
              onclick={() => {
                organizeMode = !organizeMode;
                if (organizeMode) {
                  query.set('');
                  categoryFilter.set('');
                }
                Sound.play('toggle');
              }}
            >
              <span>{organizeMode ? 'Concluir' : 'Editar'}</span>
            </button>
          {/if}

          {#if $groupedVisibleDivergences.length > 0}
            <button
              type="button"
              class="fold-toggle-btn"
              aria-label={allCollapsed ? 'Expandir todos os campos de divergência' : 'Recolher todos os campos de divergência'}
              title={$prefs.showHelp
                ? allCollapsed
                  ? 'Expandir todos os grupos'
                  : 'Recolher todos os grupos'
                : undefined}
              onclick={() => setAllGroupsCollapsed(!allCollapsed)}
            >
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {#if allCollapsed}
                  <path d="m4 6 4 4 4-4" />
                {:else}
                  <path d="m4 10 4-4 4 4" />
                {/if}
              </svg>
              <span>{allCollapsed ? 'Expandir' : 'Recolher'}</span>
            </button>
          {/if}

          <button
            id="copy-mode"
            type="button"
            class="copy-mode"
            role="switch"
            aria-checked={$prefs.copyMode === 'paste'}
            aria-label={$prefs.copyMode === 'copy'
              ? 'Apenas copiar. Alternar para colar.'
              : 'Copiar e colar. Alternar para apenas copiar.'}
            title={$prefs.showHelp
              ? $prefs.copyMode === 'copy'
                ? 'Disquete · Apenas copia (Ctrl + C). Clique para colar.'
                : 'Prancheta · Copia e cola automaticamente (Ctrl + V).'
              : undefined}
            onclick={toggleCopyMode}
          >
            <span aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M4 3h13l4 4v14H3V3zM7 3v7h10V3M7 21v-7h10v7" /></svg>
            </span>
            <span aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M8 5H5v17h14V5h-3M9 2h6v6H9zM8 12h8M8 16h8" /></svg>
            </span>
          </button>
        </div>
      </div>

      {#if quickAddOpen}
        <div class="quick-div-panel animate-fade-up" role="region" aria-label="Adicionar divergência">
          <div class="quick-div-top">
            <strong>Nova divergência em {projectLabel($activeCity.name || 'Projeto Local')}</strong>
            {#if $categoriesList.length > 0}
              <div class="quick-cat-switch">
                <button
                  type="button"
                  class={[quickAddCategoryMode === 'existing' && 'active']}
                  onclick={() => (quickAddCategoryMode = 'existing')}
                >
                  Categoria existente
                </button>
                <button
                  type="button"
                  class={[quickAddCategoryMode === 'new' && 'active']}
                  onclick={() => (quickAddCategoryMode = 'new')}
                >
                  Nova categoria
                </button>
              </div>
            {/if}
          </div>

          {#if quickAddCategoryMode === 'existing' && $categoriesList.length > 0}
            <select aria-label="Escolher categoria" bind:value={quickAddSelectedCategory}>
              {#each $categoriesList as cat (cat)}
                <option value={cat}>{cat}</option>
              {/each}
            </select>
          {:else}
            <input
              maxlength="120"
              placeholder="Nome da nova categoria (ex.: Área construída divergente)"
              aria-label="Nome da nova categoria"
              bind:value={quickAddNewCategory}
            />
          {/if}

          <textarea
            rows="2"
            maxlength="4000"
            placeholder="Texto da divergência para copiar/colar…"
            aria-label="Texto da divergência"
            bind:value={quickAddText}
          ></textarea>

          <div class="quick-div-actions">
            <Button variant="secondary" style="width:auto;padding:5px 11px;font-size:11px;" onclick={() => (quickAddOpen = false)}>
              Cancelar
            </Button>
            <Button variant="primary" style="width:auto;padding:5px 13px;font-size:11px;" onclick={() => void submitQuickAddDivergence()}>
              Adicionar divergência
            </Button>
          </div>
        </div>
      {/if}

      {#if organizeMode}
        <div class="organize-banner" role="status">
          <span>⠿ Arraste as categorias para mudar a ordem e numeração, ou clique em <b>×</b> para remover.</span>
        </div>
      {/if}

      {#if $activeCity.documentText}
        <button id="city-guide" type="button" class="guide-link" onclick={openDocumentGuide}>
          Ver orientações do PDF
        </button>
      {/if}

      <div id="list" class="list" aria-label="Divergências">
        {#if !$groupedVisibleDivergences.length}
          <p class="empty">
            {$activeCity.items.length
              ? 'Nenhum texto encontrado.'
              : 'Nenhuma divergência cadastrada. Use "+ Divergência" acima ou o botão + para importar um PDF.'}
          </p>
        {:else}
          {#each $groupedVisibleDivergences as g, gIdx (g.id)}
            <section
              class={[
                'divergence-group',
                !$collapsedGroups[g.id] && 'expanded',
                organizeMode && 'organize-card',
                dragGroupIndex === gIdx && 'is-dragging',
                dragOverGroupIndex === gIdx && dragGroupIndex !== gIdx && 'is-drag-over'
              ]}
              aria-label={`${g.number}. ${g.name}`}
              draggable={organizeMode ? 'true' : undefined}
              ondragstart={(e) => {
                if (!organizeMode) return;
                dragGroupIndex = gIdx;
                e.dataTransfer?.setData('text/plain', String(gIdx));
              }}
              ondragover={(e) => {
                if (!organizeMode) return;
                e.preventDefault();
                dragOverGroupIndex = gIdx;
              }}
              ondragleave={() => {
                if (dragOverGroupIndex === gIdx) dragOverGroupIndex = null;
              }}
              ondrop={(e) => {
                if (!organizeMode) return;
                e.preventDefault();
                if (dragGroupIndex !== null && dragGroupIndex !== gIdx) {
                  void reorderCategoryOnMainScreen(dragGroupIndex, gIdx);
                }
                dragGroupIndex = null;
                dragOverGroupIndex = null;
              }}
              ondragend={() => {
                dragGroupIndex = null;
                dragOverGroupIndex = null;
              }}
            >
              <div class="group-heading">
                <button
                  type="button"
                  class="group-toggle"
                  aria-expanded={!$collapsedGroups[g.id]}
                  onclick={() => toggleGroupCollapsed(g.id)}
                >
                  {#if organizeMode}
                    <span class="main-drag-grip" aria-hidden="true">⠿</span>
                  {/if}
                  <svg class="group-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m4 6 4 4 4-4" />
                  </svg>
                  <h3>{g.number}. {g.name}</h3>
                  <span class="group-count-badge">{g.visibleItems.length}</span>
                </button>

                {#if organizeMode}
                  <div class="main-organize-btns">
                    <button
                      type="button"
                      disabled={gIdx === 0}
                      aria-label={`Subir ${g.name}`}
                      onclick={() => void reorderCategoryOnMainScreen(gIdx, gIdx - 1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={gIdx === $groupedVisibleDivergences.length - 1}
                      aria-label={`Descer ${g.name}`}
                      onclick={() => void reorderCategoryOnMainScreen(gIdx, gIdx + 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      class="org-del"
                      aria-label={`Remover categoria ${g.name}`}
                      title="Remover categoria inteira"
                      onclick={() => void removeEntireDivergenceCategory(g.name)}
                    >
                      ×
                    </button>
                  </div>
                {:else}
                  <button
                    type="button"
                    class={['shortcut-chip', (Boolean($keyIssues[g.id]) || !$prefs.shortcuts) && 'unavailable']}
                    aria-label={`Atalho da categoria ${g.name}`}
                    title={$prefs.showHelp ? $keyIssues[g.id] || 'Alterar atalho desta categoria' : undefined}
                    onclick={() => openShortcutEditor(g.items[0])}
                  >
                    {shortcutText(getGroupShortcut(g.name))}
                  </button>

                  <button
                    type="button"
                    class="guidance-document"
                    aria-label={`Orientações: ${g.number}. ${g.name}`}
                    title={$prefs.showHelp ? 'Ver orientações' : undefined}
                    onclick={() => openCategoryGuidance(g.name)}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6" />
                    </svg>
                  </button>
                {/if}
              </div>

              {#if !$collapsedGroups[g.id]}
                <div class="group-items animate-fade-up">
                  {#each g.visibleItems as item (item.key)}
                    {@const view = formatDivergenceWithVision(item, $activeCity, $visionLive, $visionActive)}
                    <div class="sub-divergence-wrap">
                      <button
                        type="button"
                        class={['sub-divergence', view.adjusted && 'vision-live-item']}
                        aria-label={`${$prefs.copyMode === 'paste' ? 'Colar' : 'Copiar'}: ${view.text}`}
                        onclick={() => void chooseDivergenceItem(item)}
                      >
                        <span class="sub-number">{g.number}.{itemPosition(g.items, item.key)}</span>
                        <span class="divergence-text">{view.text}</span>
                        <span class="paste-label">
                          {view.adjusted ? 'Vision' : $prefs.copyMode === 'paste' ? 'Colar' : 'Copiar'}
                        </span>
                      </button>
                      {#if organizeMode}
                        <button
                          type="button"
                          class="sub-remove-btn"
                          aria-label={`Remover divergência ${g.number}.${itemPosition(g.items, item.key)}`}
                          title="Remover esta divergência"
                          onclick={() => void removeSingleDivergenceItem(item.key)}
                        >
                          ×
                        </button>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/if}
            </section>
          {/each}
        {/if}
      </div>
    </section>
  {/if}

  <!-- Page: Parameters -->
  {#if $activePage === 'parameters' && $prefs.showParameters}
    <section id="parameters-page" class="content-page" aria-label="Parâmetros do projeto">
      <div id="parameters-list" class="parameters-list">
        {#if !$filledParameters.length}
          <p class="empty-parameters">
            Este projeto ainda não tem parâmetros. Use o lápis para cadastrar ou importar um PDF.
          </p>
        {:else}
          {#each $filledParameters as section, index (section.title + index)}
            <details class="parameter-menu" ontoggle={() => reactMascot('idea')}>
              <summary>
                <span class="parameter-number">{String(index + 1).padStart(2, '0')}</span>
                <span>{parameterLabel(section.title)}</span>
              </summary>
              <div class="guidance-text">
                {#each section.text.split('\n').filter((line) => line.trim()) as line, li (li)}
                  <p class="guidance-line">
                    {#each guidanceTokens(line) as token, ti (ti)}
                      {#if token.emphasis}
                        <strong>{token.text}</strong>
                      {:else}
                        {token.text}
                      {/if}
                    {/each}
                  </p>
                {/each}
              </div>
            </details>
          {/each}
        {/if}
      </div>
    </section>
  {/if}

  <!-- Page: Custom Modular Plugin Panel -->
  {#if activeModulePanel}
    <section class="content-page" aria-label={activeModulePanel.name}>
      <div class="parameters-list">
        <p class="small" style="margin:0 0 6px;">{activeModulePanel.description}</p>
        {#each activeModulePanel.items as item, idx (idx)}
          <div class="divergence-group expanded">
            <div class="group-heading" style="grid-template-columns:minmax(0,1fr) auto;">
              <h3 style="padding:2px 4px;">{item.title}</h3>
              {#if item.action !== 'note'}
                <Button variant="chip" onclick={() => void copyOrPasteText(item.text)}>
                  {$prefs.copyMode === 'paste' ? 'Colar' : 'Copiar'}
                </Button>
              {/if}
            </div>
            <div class="guidance-text" style="padding:10px 12px;">
              <p class="guidance-line" style="margin:0;padding:0;border:0;">{item.text}</p>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if $activePage === 'oficina'}<Oficina />{/if}
  {#if $activePage === 'ajuda'}<Ajuda />{/if}
  {#if $activePage === 'vision'}
    {#key $visionCity.id}<Vision city={$visionCity} />{/key}
  {/if}
  <!-- Page: Plugins+ -->
  {#if $activePage === 'plugins'}
    <PluginsView {onPluginOperate} {onPluginImport} {onJanusAiOperate} {onModuleToggle} {onModuleRemove} />
  {/if}

  <!-- Fallback: No Active Menu -->
  {#if noActiveMenu && $activePage !== 'oficina' && $activePage !== 'vision' && $activePage !== 'ajuda'}
    <section id="no-active-menu" class="no-active-menu">
      <span aria-hidden="true">☁</span>
      <p>Nenhum menu ativo por aqui...</p>
      <small>Você pode ativar os menus nas configurações.</small>
    </section>
  {/if}

  <!-- Fixed Footer (GI logo centered, version right-aligned on all pages) -->
  <footer class="app-footer">
    <span id="shortcut-hint" data-help>
      {tauriService.isNative && $prefs.shortcuts
        ? 'Ctrl + Shift + D · abrir / recolher'
        : 'Cópia local · seus dados ficam aqui'}
    </span>
    <img class="gi-logo" src="./gi-logo.png" alt="GI Geotecnologia" width="38" height="34" decoding="async" />
    <button
      id="about"
      type="button"
      class="release-button"
      aria-label={`Sobre o Janus ${APP_VERSION}`}
      onclick={() => {
        activeModal.set('about');
        reactMascot('proud', 'navigate');
      }}
    >
      Janus {APP_VERSION}
    </button>
  </footer>
</section>

<style>
  .vision-realtime-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 6px 10px;
    border-radius: var(--radius-md);
    background: linear-gradient(90deg, rgba(34, 139, 94, 0.12) 0%, var(--surface-card-strong) 75%);
    border: 1px solid rgba(34, 139, 94, 0.34);
    font-size: 11px;
    flex-shrink: 0;
  }

  .vision-strip-readings {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .vision-strip-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 3px rgba(34, 139, 94, 0.18);
    animation: stripPulse 1.6s ease-in-out infinite;
  }

  @keyframes stripPulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }

  .vision-strip-chip {
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    color: var(--ink-secondary);
    font-size: 10.5px;
  }

  .vision-strip-chip b {
    color: var(--ink-primary);
  }

  .vision-strip-actions {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .vision-strip-actions button {
    padding: 3px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }

  .vision-strip-actions button:hover {
    border-color: var(--accent);
  }

  .vision-strip-actions button.strip-off {
    color: #c62828;
    border-color: rgba(198, 40, 40, 0.35);
  }

  .vision-strip-actions button.strip-off:hover {
    background: #c62828;
    border-color: #c62828;
    color: #ffffff;
  }

  .active-tool-chip {
    border-color: var(--accent) !important;
    background: var(--accent-soft) !important;
    color: var(--accent) !important;
  }

  .quick-div-panel {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 11px;
    border-radius: var(--radius-md);
    border: 1px solid var(--accent);
    background: var(--surface-card-strong);
    flex-shrink: 0;
  }

  .quick-div-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .quick-div-top strong {
    font-size: 11.2px;
    color: var(--ink-primary);
  }

  .quick-cat-switch {
    display: inline-flex;
    background: var(--surface-muted);
    padding: 2px;
    border-radius: var(--radius-xs);
    gap: 2px;
  }

  .quick-cat-switch button {
    font-size: 10px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: var(--radius-xs);
    color: var(--ink-muted);
    cursor: pointer;
  }

  .quick-cat-switch button.active {
    background: var(--surface-card-strong);
    color: var(--accent);
  }

  .quick-div-panel input,
  .quick-div-panel select,
  .quick-div-panel textarea {
    margin: 0;
    font-size: 11.5px;
  }

  .quick-div-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .organize-banner {
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    border: 1px dashed var(--accent);
    color: var(--accent);
    font-size: 10.8px;
    flex-shrink: 0;
  }

  .organize-card {
    cursor: grab;
  }

  .organize-card.is-dragging {
    opacity: 0.45;
  }

  .organize-card.is-drag-over {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent-soft);
  }

  .main-drag-grip {
    color: var(--ink-muted);
    font-size: 12px;
    margin-right: 2px;
  }

  .main-organize-btns {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    grid-column: 2 / 4;
    justify-self: end;
  }

  .main-organize-btns button {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border-radius: var(--radius-xs);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    padding: 0;
  }

  .main-organize-btns button:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--accent);
  }

  .main-organize-btns button:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .main-organize-btns button.org-del {
    color: var(--danger);
    border-color: rgba(200, 48, 35, 0.35);
  }

  .main-organize-btns button.org-del:hover {
    background: rgba(200, 48, 35, 0.12);
    border-color: var(--danger);
  }

  .sub-divergence-wrap {
    display: flex;
    align-items: stretch;
    gap: 4px;
  }

  .sub-divergence-wrap > .sub-divergence {
    flex: 1;
    min-width: 0;
  }

  .sub-remove-btn {
    width: 26px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: var(--radius-sm);
    border: 1px solid rgba(200, 48, 35, 0.3);
    background: rgba(200, 48, 35, 0.06);
    color: var(--danger);
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
  }

  .sub-remove-btn:hover {
    background: #c62828;
    border-color: #c62828;
    color: #fff;
  }

  .call-launch-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
</style>
