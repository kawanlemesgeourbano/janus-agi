<script lang="ts">
  import { projectLabel } from '../../models/project-ui.mjs';
  import { agentLabel } from '../../models/interaction-model.mjs';
  import Button from '../common/Button.svelte';
  import {
    activeModal,
    activePage,
    catalog,
    configureAppShortcuts,
    connectedAgent,
    filledParameters,
    groups,
    janusAiStatus,
    prefs,
    projectEditorMode,
    reactMascot,
    updatePrefs
  } from '../../app/state';
  import { openChat, openSettings, resetProjectFilters, showPage } from '../../app/navigation';
  import { Sound } from '../../modules/avatar/sound';
  import { activePluginPanels } from '../../modules/plugins/registry';
  import { visionActive } from '../../modules/vision/monitor';

  function handleCityChange(e: Event) {
    const id = (e.currentTarget as HTMLSelectElement).value;
    updatePrefs((p) => {
      p.city = id;
    });
    resetProjectFilters();
    reactMascot('scanning', 'scan');
    void configureAppShortcuts();
  }

  function openProjectModal(edit: boolean) {
    projectEditorMode.set({ edit });
    activeModal.set('project-editor');
    reactMascot('curious', 'open');
  }

  function openTeamCalls() {
    Sound.play('navigate');
    activeModal.set('team-call');
    reactMascot('wave', 'open');
  }
</script>

<aside class="sidebar" aria-label="Navegação lateral do Janus">
  <div>
    <div class="city-row">
      <label class="field-label" style="margin:0" for="sidebar-city">PROJETO ATIVO</label>
      <button
        type="button"
        class="local"
        title={$prefs.showHelp
          ? $connectedAgent
            ? `${$connectedAgent.provider} · ${$connectedAgent.model}`
            : 'Configurar agente IA'
          : undefined}
        onclick={() => openSettings('agent')}
      >
        <i></i>
        <span>{$connectedAgent ? agentLabel($connectedAgent) : 'Local'}</span>
      </button>
    </div>

    <div class="city-select">
      <div class="project-select-wrap">
        <select
          id="sidebar-city"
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
        variant="secondary"
        style="padding:0;width:32px;flex-shrink:0;"
        disabled={!$catalog.length}
        aria-label="Editar projeto ativo"
        title={$prefs.showHelp ? 'Editar projeto ativo' : undefined}
        onclick={() => openProjectModal(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 4 5 5M4 20l4-1L20 7a2 2 0 0 0-5-5L3 14l-1 6z" />
        </svg>
      </Button>
      <Button
        variant="secondary"
        style="padding:0;width:32px;flex-shrink:0;font-size:18px;"
        aria-label="Adicionar projeto ou importar PDF"
        title={$prefs.showHelp ? 'Adicionar projeto ou importar PDF' : undefined}
        onclick={() => openProjectModal(false)}
      >
        +
      </Button>
    </div>
  </div>

  <nav class="sidebar-nav" aria-label="Menus do projeto">
    {#if $prefs.showVision}
      <button
        type="button"
        class={['sidebar-nav-btn', $activePage === 'vision' && 'active', $visionActive && 'vision-live-nav']}
        onclick={() => showPage('vision')}
      >
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span>Vision</span>
        </span>
        {#if $visionActive}
          <span class="pill-count vision-on">ON</span>
        {/if}
      </button>
    {/if}

    {#if $prefs.showDivergences}
      <button
        type="button"
        class={['sidebar-nav-btn', $activePage === 'divergences' && 'active']}
        onclick={() => {
          Sound.play('navigate');
          showPage('divergences');
        }}
      >
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
          </svg>
          <span>Divergências</span>
        </span>
        <span class="pill-count">{$groups.length}</span>
      </button>
    {/if}

    {#if $prefs.showParameters}
      <button
        type="button"
        class={['sidebar-nav-btn', $activePage === 'parameters' && 'active']}
        onclick={() => showPage('parameters')}
      >
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
          </svg>
          <span>Parâmetros</span>
        </span>
        <span class="pill-count">{$filledParameters.length}</span>
      </button>
    {/if}

    {#if $prefs.showOficina}
      <button type="button" class={['sidebar-nav-btn', $activePage === 'oficina' && 'active']} onclick={() => showPage('oficina')}>
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span>Check</span>
        </span>
      </button>
    {/if}

    {#if $prefs.showAjuda}
      <button type="button" class={['sidebar-nav-btn', $activePage === 'ajuda' && 'active']} onclick={() => showPage('ajuda')}>
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4" />
            <path d="M12 17.5h.01" />
          </svg>
          <span>Ajuda</span>
        </span>
      </button>
    {/if}

    {#each $activePluginPanels as panel (panel.id)}
      <button
        type="button"
        class={['sidebar-nav-btn', $activePage === `module:${panel.id}` && 'active']}
        onclick={() => showPage(`module:${panel.id}`)}
      >
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2Z" />
          </svg>
          <span>{panel.tabLabel}</span>
        </span>
        <span class="pill-count">{panel.items.length}</span>
      </button>
    {/each}

    {#if $janusAiStatus.enabled}
      <button
        type="button"
        class="sidebar-nav-btn"
        onclick={() => {
          Sound.play('navigate');
          void openChat();
        }}
      >
        <span class="nav-item-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4L12 3Z" />
          </svg>
          <span>JanusAI</span>
        </span>
        <span class="pill-count">{$janusAiStatus.sidecar.running ? 'ON' : 'Geo'}</span>
      </button>
    {/if}

    <button
      type="button"
      class="sidebar-nav-btn call-nav-btn"
      title={$prefs.showHelp ? 'Chamar usuário da Gerência, Atendimento Externo ou CQ' : undefined}
      onclick={openTeamCalls}
    >
      <span class="nav-item-label">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        <span>Chamar</span>
      </span>
    </button>

    <button
      type="button"
      class={['sidebar-nav-btn', $activePage === 'plugins' && 'active']}
      onclick={() => showPage('plugins')}
    >
      <span class="nav-item-label">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span>Plugins+</span>
      </span>
      <span class="pill-count">+</span>
    </button>

    <button type="button" class="sidebar-nav-btn" onclick={() => openSettings('general')}>
      <span class="nav-item-label">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.41 1.09H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
        <span>Configurações</span>
      </span>
    </button>
  </nav>
</aside>

<style>
  .nav-item-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .nav-item-label svg {
    flex-shrink: 0;
    opacity: 0.82;
  }

  .pill-count.vision-on {
    background: rgba(34, 139, 94, 0.18);
    color: var(--success);
  }

  .vision-live-nav:not(.active) {
    border-color: rgba(34, 139, 94, 0.3);
  }
</style>
