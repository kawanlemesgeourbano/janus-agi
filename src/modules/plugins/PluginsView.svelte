<script lang="ts">
  import Button from '../../components/common/Button.svelte';
  import {
    activePage,
    janusAiStatus,
    notify,
    pluginStatus,
    prefs,
    radialLayout,
    reactMascot,
    updatePrefs
  } from '../../app/state';
  import { openChat, showPage, showRadial } from '../../app/navigation';
  import { deactivateVision, visionActive } from '../vision/monitor';
  import { installedModules, modulesBusy, modulesMessage } from './registry';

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

  let anyActivePlugin = $derived(
    $prefs.showVision ||
      $visionActive ||
      $prefs.showOficina ||
      $prefs.showAjuda ||
      Boolean($pluginStatus.installed && $pluginStatus.enabled) ||
      Boolean($janusAiStatus.installed && $janusAiStatus.enabled) ||
      $installedModules.some((m) => m.enabled)
  );

  function handleBack() {
    if ($radialLayout) void showRadial(false);
    else showPage('divergences');
  }

  function handleFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      onPluginImport(file);
      input.value = '';
    }
  }

  function toggleVisionPlugin() {
    const next = !$prefs.showVision;
    updatePrefs((p) => {
      p.showVision = next;
    });
    if (!next) {
      deactivateVision();
      if ($activePage === 'vision') showPage('divergences');
    }
    reactMascot('wink', 'toggle');
  }

  function toggleCheckPlugin() {
    const next = !$prefs.showOficina;
    updatePrefs((p) => {
      p.showOficina = next;
    });
    if (!next && $activePage === 'oficina') showPage('divergences');
    reactMascot('wink', 'toggle');
  }

  function toggleAjudaPlugin() {
    const next = !$prefs.showAjuda;
    updatePrefs((p) => {
      p.showAjuda = next;
    });
    if (!next && $activePage === 'ajuda') showPage('divergences');
    reactMascot('wink', 'toggle');
  }

  function disableAllPlugins() {
    deactivateVision();
    updatePrefs((p) => {
      p.showVision = false;
      p.showOficina = false;
      p.showAjuda = false;
    });
    if ($pluginStatus.installed && $pluginStatus.enabled) {
      onPluginOperate('toggle', false);
    }
    if ($janusAiStatus.installed && $janusAiStatus.enabled) {
      onJanusAiOperate('toggle', false);
    }
    for (const mod of $installedModules) {
      if (mod.enabled) onModuleToggle(mod.id, false);
    }
    reactMascot('wink', 'toggle');
    notify('Todos os plugins foram desativados.');
  }
</script>

<section id="plugins-page" class="plugins-page" aria-label="Plugins">
  <div class="plugins-page-top">
    <div class="plugins-title-left">
      <Button id="plugins-back" variant="secondary" style="width:auto;padding:6px 12px;" onclick={handleBack}>
        ← Voltar
      </Button>
      <h2>Plugins</h2>
    </div>

    <div class="plugins-top-actions">
      <button
        type="button"
        class="disable-all-btn"
        disabled={!anyActivePlugin || $pluginStatus.busy || $janusAiStatus.busy || $modulesBusy}
        onclick={disableAllPlugins}
      >
        Desativar todos
      </button>

      <label class="plugin-import-button">
        + Inserir plugin (.json)
        <input
          type="file"
          accept=".json,.janus-plugin.json,application/json"
          aria-label="Inserir plugin (.json)"
          disabled={$pluginStatus.busy || $modulesBusy}
          onchange={handleFileChange}
        />
      </label>
    </div>
  </div>

  {#if $modulesMessage}
    <p class="small" role="status" style="margin:0;color:var(--accent);font-weight:600;">{$modulesMessage}</p>
  {/if}

  <div class="plugins-unified-list">
    <!-- Vision -->
    <article class={['plugin-list-row', $prefs.showVision && 'is-enabled']}>
      <div class="plugin-meta">
        <div class="plugin-heading-line">
          <span class="plugin-icon-chip" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </span>
          <h3>Vision</h3>
          {#if $visionActive}
            <span class="plugin-live-badge">Lendo em tempo real</span>
          {:else if $prefs.showVision}
            <span class="plugin-active-pill">Ativo</span>
          {/if}
        </div>
        {#if $prefs.showHelp}
          <p class="small plugin-desc">
            Monitora os cantos de Lote e Construção em tempo real e ajusta automaticamente as divergências copiadas.
          </p>
        {/if}
      </div>
      <div class="plugin-actions">
        {#if $prefs.showVision}
          <Button
            variant="primary"
            style="width:auto;padding:6px 11px;"
            onclick={() => {
              reactMascot('scanning', 'navigate');
              showPage('vision');
            }}
          >
            Abrir
          </Button>
        {/if}
        <Button
          variant="secondary"
          role="switch"
          aria-checked={$prefs.showVision}
          style="width:auto;padding:6px 11px;"
          onclick={toggleVisionPlugin}
        >
          {$prefs.showVision ? 'Desativar' : 'Ativar'}
        </Button>
      </div>
    </article>

    <!-- Check -->
    <article class={['plugin-list-row', $prefs.showOficina && 'is-enabled']}>
      <div class="plugin-meta">
        <div class="plugin-heading-line">
          <span class="plugin-icon-chip" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 11l3 3L22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
          </span>
          <h3>Check</h3>
          {#if $prefs.showOficina}
            <span class="plugin-active-pill">Ativo</span>
          {/if}
        </div>
        {#if $prefs.showHelp}
          <p class="small plugin-desc">
            Conferência de planilhas CSV, geração de PDFs de divergências e Panorama do projeto.
          </p>
        {/if}
      </div>
      <div class="plugin-actions">
        {#if $prefs.showOficina}
          <Button
            variant="primary"
            style="width:auto;padding:6px 11px;"
            onclick={() => {
              reactMascot('curious', 'navigate');
              showPage('oficina');
            }}
          >
            Abrir
          </Button>
        {/if}
        <Button
          variant="secondary"
          role="switch"
          aria-checked={$prefs.showOficina}
          style="width:auto;padding:6px 11px;"
          onclick={toggleCheckPlugin}
        >
          {$prefs.showOficina ? 'Desativar' : 'Ativar'}
        </Button>
      </div>
    </article>

    <!-- Ajuda -->
    <article class={['plugin-list-row', $prefs.showAjuda && 'is-enabled']}>
      <div class="plugin-meta">
        <div class="plugin-heading-line">
          <span class="plugin-icon-chip" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9.5" />
              <path d="M9.4 9.3a2.7 2.7 0 1 1 4.3 2.2c-.9.6-1.7 1.2-1.7 2.3" />
              <circle cx="12" cy="17.2" r="0.6" fill="currentColor" />
            </svg>
          </span>
          <h3>Ajuda</h3>
          {#if $prefs.showAjuda}
            <span class="plugin-active-pill">Ativo</span>
          {/if}
        </div>
        {#if $prefs.showHelp}
          <p class="small plugin-desc">
            Busca automaticamente suas dúvidas nos exemplos práticos de construções, lotes e casos especiais.
          </p>
        {/if}
      </div>
      <div class="plugin-actions">
        {#if $prefs.showAjuda}
          <Button
            variant="primary"
            style="width:auto;padding:6px 11px;"
            onclick={() => {
              reactMascot('idea', 'navigate');
              showPage('ajuda');
            }}
          >
            Abrir
          </Button>
        {/if}
        <Button
          variant="secondary"
          role="switch"
          aria-checked={$prefs.showAjuda}
          style="width:auto;padding:6px 11px;"
          onclick={toggleAjudaPlugin}
        >
          {$prefs.showAjuda ? 'Desativar' : 'Ativar'}
        </Button>
      </div>
    </article>

    <!-- Menu circular -->
    <article class={['plugin-list-row', $pluginStatus.enabled && 'is-enabled']}>
      <div class="plugin-meta">
        <div class="plugin-heading-line">
          <span class="plugin-icon-chip" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="3.5" />
              <path d="M12 3v5.5M18.4 5.6l-3.9 3.9M21 12h-5.5" />
            </svg>
          </span>
          <h3>{$pluginStatus.layout?.name || 'Menu circular'}</h3>
          {#if $pluginStatus.enabled}
            <span class="plugin-active-pill">Ativo</span>
          {/if}
        </div>
        {#if $prefs.showHelp || $pluginStatus.busy}
          <p class="plugin-state" role="status">
            {$pluginStatus.busy ? 'Aguarde…' : $pluginStatus.message}
          </p>
        {/if}
      </div>
      <div class="plugin-actions">
        {#if !$pluginStatus.installed}
          <Button
            variant="secondary"
            style="width:auto;padding:6px 11px;"
            disabled={$pluginStatus.busy}
            onclick={() => {
              reactMascot('scanning', 'scan');
              onPluginOperate('install');
            }}
          >
            Ativar
          </Button>
        {:else}
          <Button
            variant="secondary"
            role="switch"
            aria-checked={$pluginStatus.enabled}
            style="width:auto;padding:6px 11px;"
            disabled={$pluginStatus.busy || (!$pluginStatus.layout && !$pluginStatus.enabled)}
            onclick={() => {
              reactMascot('wink', 'toggle');
              onPluginOperate('toggle', !$pluginStatus.enabled);
            }}
          >
            {$pluginStatus.enabled ? 'Desativar' : 'Ativar'}
          </Button>
          <Button
            variant="ghost"
            style="width:auto;padding:6px 9px;"
            disabled={$pluginStatus.busy}
            onclick={() => onPluginOperate('remove')}
          >
            Remover
          </Button>
        {/if}
      </div>
    </article>

    <!-- JanusAI -->
    <article class={['plugin-list-row', $janusAiStatus.enabled && 'is-enabled']}>
      <div class="plugin-meta">
        <div class="plugin-heading-line">
          <span class="plugin-icon-chip" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4L12 3Z" />
              <path d="M19 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z" />
            </svg>
          </span>
          <h3>JanusAI</h3>
          {#if $janusAiStatus.enabled}
            <span class="plugin-active-pill">Ativo</span>
          {/if}
          <span class="plugin-experimental-alert" role="note">
            ⚠ Experimental · pode conter bugs
          </span>
        </div>
        {#if $prefs.showHelp}
          <p class="small plugin-desc">
            Central de agentes geoespaciais integrados com LLMs e QGIS.
          </p>
        {/if}
        {#if $janusAiStatus.busy}
          <p class="plugin-state" role="status">Aguarde…</p>
        {/if}
      </div>
      <div class="plugin-actions">
        {#if !$janusAiStatus.installed}
          <Button
            variant="secondary"
            style="width:auto;padding:6px 11px;"
            disabled={$janusAiStatus.busy}
            onclick={() => {
              reactMascot('scanning', 'scan');
              onJanusAiOperate('install');
            }}
          >
            Instalar
          </Button>
        {:else}
          {#if $janusAiStatus.enabled}
            <Button
              variant="primary"
              style="width:auto;padding:6px 11px;"
              disabled={$janusAiStatus.busy}
              onclick={() => void openChat()}
            >
              Abrir
            </Button>
          {/if}
          <Button
            variant="secondary"
            role="switch"
            aria-checked={$janusAiStatus.enabled}
            style="width:auto;padding:6px 11px;"
            disabled={$janusAiStatus.busy}
            onclick={() => {
              reactMascot('wink', 'toggle');
              onJanusAiOperate('toggle', !$janusAiStatus.enabled);
            }}
          >
            {$janusAiStatus.enabled ? 'Desativar' : 'Ativar'}
          </Button>
          <Button
            variant="ghost"
            style="width:auto;padding:6px 9px;"
            disabled={$janusAiStatus.busy}
            onclick={() => onJanusAiOperate('remove')}
          >
            Remover
          </Button>
        {/if}
      </div>
    </article>

    <!-- User-imported custom plugins in the same unified list -->
    {#each $installedModules as mod (mod.id)}
      <article class={['plugin-list-row', mod.enabled && 'is-enabled']}>
        <div class="plugin-meta">
          <div class="plugin-heading-line">
            <span class="plugin-icon-chip" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2Z" />
                <path d="M12 22V11M20 6.5L12 11 4 6.5" />
              </svg>
            </span>
            <h3>{mod.manifest.name}</h3>
            {#if mod.enabled}
              <span class="plugin-active-pill">Ativo</span>
            {/if}
          </div>
          {#if $prefs.showHelp && mod.manifest.description}
            <p class="small plugin-desc">{mod.manifest.description}</p>
          {/if}
        </div>
        <div class="plugin-actions">
          <Button
            variant="secondary"
            role="switch"
            aria-checked={mod.enabled}
            style="width:auto;padding:6px 11px;"
            disabled={$modulesBusy}
            onclick={() => {
              reactMascot('wink', 'toggle');
              onModuleToggle(mod.id, !mod.enabled);
            }}
          >
            {mod.enabled ? 'Desativar' : 'Ativar'}
          </Button>
          <Button
            variant="ghost"
            style="width:auto;padding:6px 9px;"
            disabled={$modulesBusy}
            onclick={() => onModuleRemove(mod.id)}
          >
            Remover
          </Button>
        </div>
      </article>
    {/each}
  </div>
</section>

<style>
  .plugins-page-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .plugins-title-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .plugins-title-left h2 {
    margin: 0;
    font-size: 16px;
  }

  .plugins-top-actions {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .disable-all-btn {
    padding: 6px 11px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(200, 48, 35, 0.35);
    background: rgba(200, 48, 35, 0.08);
    color: #c62828;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.18s ease, border-color 0.18s ease, color 0.18s ease;
  }

  :global([data-theme='dark']) .disable-all-btn {
    background: rgba(229, 83, 75, 0.15);
    border-color: rgba(229, 83, 75, 0.4);
    color: #ff7b72;
  }

  .disable-all-btn:hover:not(:disabled) {
    background: #c62828;
    border-color: #c62828;
    color: #ffffff;
  }

  .disable-all-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .plugins-unified-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .plugin-list-row {
    transition:
      border-color 0.2s ease,
      box-shadow 0.2s ease,
      transform 0.16s ease;
  }

  .plugin-list-row:hover {
    border-color: var(--border-control);
    box-shadow: 0 4px 14px rgba(24, 48, 68, 0.06);
  }

  .plugin-list-row.is-enabled {
    border-color: rgba(60, 110, 140, 0.38);
  }

  .plugin-meta {
    min-width: 0;
    flex: 1;
  }

  .plugin-heading-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .plugin-heading-line h3 {
    margin: 0;
    font-size: 13px;
  }

  .plugin-icon-chip {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
    flex-shrink: 0;
  }

  .plugin-desc {
    margin: 5px 0 0;
  }

  .plugin-active-pill {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .plugin-live-badge {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: rgba(34, 139, 94, 0.14);
    color: var(--success);
  }

  .plugin-experimental-alert {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: rgba(217, 119, 6, 0.14);
    border: 1px solid rgba(217, 119, 6, 0.34);
    color: #b45309;
  }

  :global([data-theme='dark']) .plugin-experimental-alert {
    background: rgba(245, 158, 11, 0.16);
    border-color: rgba(245, 158, 11, 0.38);
    color: #fbbf24;
  }
</style>
