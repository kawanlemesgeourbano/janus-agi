<script lang="ts">
  import Modal from '../../components/common/Modal.svelte';
  import Card from '../../components/common/Card.svelte';
  import Button from '../../components/common/Button.svelte';
  import FontsPanel from '../fonts/FontsPanel.svelte';
  import type { FontRole } from '../fonts/fonts';
  import { connectAiAgent, disconnectAiAgent, PROVIDER_DEFAULTS, providerFormatHelp, testAiConnection } from '../ai/ai';
  import { tauriService } from '../../services/tauri';
  import { copyDiagnosticLogs, exportDiagnosticLogs, getLogCount } from '../../services/logger';
  import { visionActive, visionLive } from '../vision/monitor';
  import {
    FONT_PRESETS,
    SECTORS,
    type FontPreset,
    type SettingsSection
  } from '../../app/config';
  import { projectLabel } from '../../models/project-ui.mjs';
  import {
    QUICK_SHORTCUT_KEYS,
    applyQuickSlotsToBindings,
    assignQuickSlot,
    buildQuickSlotsFromBindings
  } from '../../models/divergence-order.mjs';
  import { installedModules } from '../plugins/registry';
  import {
    activeCity,
    activeModal,
    activePage,
    aiBusy,
    aiStatusMessage,
    authUser,
    configureAppShortcuts,
    connectedAgent,
    groups,
    janusAiStatus,
    notify,
    openLoginScreen,
    pluginStatus,
    prefs,
    prefsSaved,
    radialShown,
    reactMascot,
    resetAllPreferences,
    savePrefs,
    setCornerMode,
    setFontPreset,
    setTheme,
    settingsSection,
    shortcutError,
    signOutAccount,
    systemName,
    updatePrefs,
    updaterStatus
  } from '../../app/state';
  import {
    clearPositionSlot,
    closeChat,
    dockWindow,
    openChat,
    rebuildRadialSide,
    savePositionSlot,
    setCompact,
    showPage,
    showRadial,
    syncRadialAgentName,
    usePositionSlot
  } from '../../app/navigation';

  let {
    onCheckUpdate,
    onToggleAutoUpdate,
    onApplyUpdate,
    onSelectFont,
    onRestoreFont,
    onPluginOperate,
    onJanusAiOperate,
    onModuleToggle
  }: {
    onCheckUpdate: () => void;
    onToggleAutoUpdate: (enabled: boolean) => void;
    onApplyUpdate: () => void;
    onSelectFont: (role: FontRole, file: File) => void;
    onRestoreFont: (role: FontRole) => void;
    onPluginOperate: (action: 'install' | 'toggle' | 'remove', enabled?: boolean) => void;
    onJanusAiOperate: (action: 'install' | 'toggle' | 'remove', enabled?: boolean) => void;
    onModuleToggle: (id: string, enabled: boolean) => void;
  } = $props();

  let agentProvider = $state('gemini');
  const presets: Record<string, string> = {
    groq: 'https://api.groq.com/openai/v1',
    ollama: 'http://127.0.0.1:11434/v1'
  };
  let models = $state<string[]>([]);
  function changeProvider(next: string) {
    agentProvider = next;
    agentUrl = presets[next] ?? PROVIDER_DEFAULTS[next] ?? '';
    agentModel = next === 'gemini' ? $prefs.geminiModel : next === 'groq' ? 'openai/gpt-oss-20b' : '';
    agentKey = '';
    models = [];
    aiStatusMessage.set('');
  }
  async function listModels() {
    if ($aiBusy) return;
    aiBusy.set(true);
    aiStatusMessage.set('Consultando o catálogo do provedor…');
    models = [];
    try {
      const result = await tauriService.aiListModels(buildAgentDraft(), agentKey.trim() || null, $prefs.geminiModel);
      models = result;
      if (!agentModel && result.length === 1) agentModel = result[0];
      aiStatusMessage.set(`${result.length} modelo(s) listado(s). Escolha um modelo de conversa e clique em Testar.`);
    } catch (e) {
      aiStatusMessage.set(String(e));
    } finally {
      aiBusy.set(false);
    }
  }
  let agentUrl = $state(PROVIDER_DEFAULTS.gemini);
  let agentKey = $state('');
  let agentModel = $state('gemini-flash-latest');
  let agentTemperature = $state('0.2');
  let agentMaxTokens = $state('2048');
  let confirmResetModalOpen = $state(false);
  let showSavedSlots = $state(false);
  let nameDraft = $state('');
  let logExportBusy = $state(false);
  let logExportMsg = $state('');

  function buildLogContext() {
    return {
      tema: $prefs.theme,
      fonte: $prefs.fontPreset,
      ancora: $prefs.anchor,
      modoCompacto: $prefs.hover,
      projetosCustomizados: $prefs.customCities.length,
      visionAtivo: $visionActive,
      visionLote: $visionLive.lotValue || ($visionLive.lotZero ? '0,00' : '-'),
      visionConstrucao: $visionLive.builtValue || ($visionLive.builtZero ? '0,00' : '-'),
      menuCircularAtivo: $pluginStatus.enabled,
      janusAiAtivo: $janusAiStatus.enabled
    };
  }

  async function handleExportLogs() {
    if (logExportBusy) return;
    logExportBusy = true;
    logExportMsg = 'Gerando arquivo de logs…';
    try {
      const { savedPath } = await exportDiagnosticLogs(buildLogContext());
      logExportMsg = `Logs salvos em: ${savedPath}`;
      notify('Logs exportados com sucesso!');
      reactMascot('proud', 'save');
    } catch (e) {
      logExportMsg = `Falha ao exportar logs: ${String(e)}`;
      notify('Não foi possível exportar os logs.', true);
    } finally {
      logExportBusy = false;
    }
  }

  async function handleCopyLogs() {
    if (logExportBusy) return;
    logExportBusy = true;
    try {
      await copyDiagnosticLogs(buildLogContext());
      logExportMsg = 'Logs copiados para a área de transferência.';
      notify('Logs copiados! Basta colar para enviar.');
      reactMascot('happy', 'finish');
    } catch (e) {
      logExportMsg = `Falha ao copiar logs: ${String(e)}`;
      notify('Não foi possível copiar os logs.', true);
    } finally {
      logExportBusy = false;
    }
  }

  let open = $derived($activeModal === 'settings');
  let isSavedSlotAnchor = $derived($prefs.anchor.startsWith('slot-'));
  let currentSectorLabel = $derived(
    SECTORS.find((s) => s.id === ($authUser?.adminSector || $prefs.sector || 'producao'))?.label ?? 'Produção'
  );
  let accountDisplayName = $derived(
    ($prefs.name || $authUser?.displayName || $systemName || 'Usuário local').trim()
  );
  let accountInitial = $derived((accountDisplayName[0] || 'J').toUpperCase());

  $effect(() => {
    if (open) {
      confirmResetModalOpen = false;
      showSavedSlots = $prefs.anchor.startsWith('slot-');
      nameDraft = $prefs.name;
      const cfg = $connectedAgent ?? {
        provider: 'gemini',
        baseUrl: PROVIDER_DEFAULTS.gemini,
        model: $prefs.geminiModel
      };
      agentProvider = Object.keys(presets).find((k) => presets[k] === cfg.baseUrl) ?? cfg.provider;
      models = [];
      agentUrl = cfg.baseUrl;
      agentModel = cfg.model;
      agentTemperature = cfg.temperature !== undefined ? String(cfg.temperature) : '0.2';
      agentMaxTokens = cfg.maxTokens !== undefined ? String(cfg.maxTokens) : '2048';
      agentKey = '';
    }
  });

  function buildAgentDraft() {
    const tempNum = Number(agentTemperature);
    const maxNum = Number(agentMaxTokens);
    return {
      provider: presets[agentProvider] ? 'compatible' : agentProvider,
      baseUrl: agentUrl,
      model: agentProvider === 'gemini' ? agentModel.trim().replace(/^models\//, '') : agentModel,
      ...(String(agentTemperature ?? '').trim() !== '' && Number.isFinite(tempNum) ? { temperature: tempNum } : {}),
      ...(String(agentMaxTokens ?? '').trim() !== '' && Number.isFinite(maxNum) ? { maxTokens: Math.round(maxNum) } : {})
    };
  }

  function closeModal() {
    confirmResetModalOpen = false;
    activeModal.set(null);
    if ($radialShown) void showRadial(false);
  }

  function handleSectionKeydown(e: KeyboardEvent, current: SettingsSection) {
    const visible: SettingsSection[] = ['general', 'appearance', 'shortcuts', 'agent'];
    const idx = visible.indexOf(current);
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % visible.length;
    else if (e.key === 'ArrowLeft') next = (idx + visible.length - 1) % visible.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = visible.length - 1;
    else return;
    e.preventDefault();
    settingsSection.set(visible[next]);
    document.getElementById(`settings-${visible[next]}-tab`)?.focus();
  }

  async function togglePinnedPref(checked: boolean) {
    updatePrefs((p) => {
      p.pinned = checked;
    });
    reactMascot('wink', checked ? 'pin' : 'unpin');
    try {
      if (tauriService.isNative) {
        await tauriService.setAlwaysOnTop(checked);
        if ($radialShown && checked) await dockWindow(true);
      }
    } catch {
      notify('Não foi possível fixar o painel.', true);
    }
  }

  async function handleAnchorChange(value: string) {
    updatePrefs((p) => {
      p.anchor = value;
    });
    await rebuildRadialSide();
    await dockWindow(true);
  }

  async function activateSavedPositionsMode() {
    showSavedSlots = true;
    if (!isSavedSlotAnchor) {
      await savePositionSlot(0);
    }
  }

  async function handleConnectAi() {
    if ($aiBusy) return;
    aiBusy.set(true);
    aiStatusMessage.set('Testando conexão com o provedor…');
    try {
      const cfg = await connectAiAgent(agentKey, buildAgentDraft());
      connectedAgent.set(cfg);
      updatePrefs((p) => {
        if (cfg.provider === 'gemini') p.geminiModel = cfg.model;
        p.welcomeAttempt = undefined;
        p.welcomeCache = undefined;
      });
      agentKey = '';
      aiStatusMessage.set('Conectado. Clique no rosto do Janus ou use Ctrl + Shift + Espaço para conversar.');
      syncRadialAgentName();
      reactMascot('wave', 'connected');
      await configureAppShortcuts();
      activeModal.set(null);
      await openChat();
    } catch (e) {
      aiStatusMessage.set(String(e));
      reactMascot('glitch', 'glitch');
    } finally {
      aiBusy.set(false);
    }
  }

  async function handleTestAi() {
    if ($aiBusy) return;
    aiBusy.set(true);
    aiStatusMessage.set('Testando conexão com o provedor…');
    try {
      const msg = await testAiConnection(agentKey, buildAgentDraft(), $prefs.geminiModel);
      aiStatusMessage.set(msg);
      reactMascot('happy', 'connected');
    } catch (e) {
      aiStatusMessage.set(String(e));
      reactMascot('glitch', 'glitch');
    } finally {
      aiBusy.set(false);
    }
  }

  async function handleRemoveAi() {
    if ($aiBusy) return;
    try {
      await disconnectAiAgent();
      connectedAgent.set(null);
      updatePrefs((p) => {
        p.welcomeCache = undefined;
      });
      agentKey = '';
      aiStatusMessage.set('Nenhum agente conectado.');
      syncRadialAgentName();
      await closeChat();
      await configureAppShortcuts();
    } catch {
      aiStatusMessage.set('Não foi possível remover a chave. Tente novamente.');
    }
  }

  function handleConfirmResetPreferences() {
    confirmResetModalOpen = false;
    void resetAllPreferences();
  }

  let activeCategoryNames = $derived($groups.map((g) => g.name));
  let prefixDisplayLabel = $derived($prefs.prefix === 'Alt+Shift' ? 'Alt + Shift' : 'Ctrl + Shift');
  let activeQuickSlots = $derived(
    buildQuickSlotsFromBindings(
      activeCategoryNames,
      $prefs.bindings[$prefs.city] ?? {},
      $prefs.prefix
    ) as Record<string, string>
  );

  async function assignSettingsQuickSlot(slotKey: string, categoryName: string) {
    if (!$prefs.city) return;
    const nextSlots = assignQuickSlot(activeQuickSlots, slotKey, categoryName) as Record<string, string>;
    updatePrefs((p) => {
      p.bindings[p.city] = applyQuickSlotsToBindings(
        activeCategoryNames,
        nextSlots,
        p.prefix,
        p.bindings[p.city] ?? {},
        true
      ) as Record<string, string>;
    });
    reactMascot('wink', 'toggle');
    await configureAppShortcuts();
  }

  async function fillFirstTenQuickSlots() {
    if (!$prefs.city) return;
    const nextSlots: Record<string, string> = Object.fromEntries(
      QUICK_SHORTCUT_KEYS.map((k: string) => [k, ''])
    );
    activeCategoryNames.slice(0, 10).forEach((cat, idx) => {
      nextSlots[QUICK_SHORTCUT_KEYS[idx]] = cat;
    });
    updatePrefs((p) => {
      p.bindings[p.city] = applyQuickSlotsToBindings(
        activeCategoryNames,
        nextSlots,
        p.prefix,
        p.bindings[p.city] ?? {},
        true
      ) as Record<string, string>;
    });
    reactMascot('happy', 'toggle');
    await configureAppShortcuts();
  }

  async function clearAllQuickShortcuts() {
    if (!$prefs.city) return;
    const emptySlots: Record<string, string> = Object.fromEntries(
      QUICK_SHORTCUT_KEYS.map((k: string) => [k, ''])
    );
    updatePrefs((p) => {
      p.bindings[p.city] = applyQuickSlotsToBindings(
        activeCategoryNames,
        emptySlots,
        p.prefix,
        p.bindings[p.city] ?? {},
        false
      ) as Record<string, string>;
    });
    reactMascot('wink', 'toggle');
    await configureAppShortcuts();
  }
</script>

<Modal
  {open}
  id="preferences"
  title="Configurações"
  closeLabel="Fechar configurações"
  maxWidth="484px"
  onclose={closeModal}
>
  {#snippet headerExtra()}
    <div class="settings-nav" role="tablist" aria-label="Grupos de configurações" style="padding:10px 0 0;border:0;">
      {#each [
        ['general', 'Geral', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-1.7-1l-.4-2.6h-4l-.4 2.6a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6c.1-.3.1-.7.1-1Z'],
        ['appearance', 'Aparência', 'M12 3a9 9 0 1 0 9 9c0-.5-.4-1-1-1h-2.5a2 2 0 0 1-2-2V6.5c0-.6-.5-1-1-1A9 9 0 0 0 12 3Z'],
        ['shortcuts', 'Atalhos', 'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm3 4h2m3 0h2m3 0h1M7 14h10'],
        ['agent', 'Agente', 'M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4L12 3Z']
      ] as [id, label, iconPath] (id)}
        <button
          id={`settings-${id}-tab`}
          type="button"
          role="tab"
          class="settings-tab-btn"
          aria-selected={$settingsSection === id}
          tabindex={$settingsSection === id ? 0 : -1}
          onclick={() => settingsSection.set(id as SettingsSection)}
          onkeydown={(e) => handleSectionKeydown(e, id as SettingsSection)}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d={iconPath} />
          </svg>
          <span>{label}</span>
        </button>
      {/each}
    </div>
  {/snippet}

  {#key $settingsSection}
    <div class="settings-section-pane">
      {#if $settingsSection === 'general'}
        <Card title="Conta" badge={$authUser ? 'Conectada' : 'Local'}>
          <div class="account-summary">
            <div class="account-badge-wrap">
              <span class="account-avatar" aria-hidden="true">{accountInitial}</span>
              <div class="account-identity">
                <strong>{accountDisplayName}</strong>
                {#if $authUser}
                  <span>{$authUser.email}</span>
                {:else}
                  <span>Conta local</span>
                {/if}
              </div>
            </div>
            {#if $authUser}
              <span class={['prefs-status-pill', $prefsSaved ? 'saved' : 'saving']} role="status">
                {$prefsSaved ? 'Preferências salvas' : 'Salvando…'}
              </span>
            {/if}
          </div>

          <label class="field-label" style="margin-top:4px;" for="user-name">NOME DE EXIBIÇÃO</label>
          <input
            id="user-name"
            maxlength="100"
            placeholder={$systemName || 'Seu nome'}
            bind:value={nameDraft}
            oninput={() =>
              updatePrefs((p) => {
                p.name = nameDraft;
              })}
          />

          <div class="account-actions-row">
            {#if $authUser}
              <Button variant="secondary" onclick={() => void signOutAccount()}>Sair da conta</Button>
            {:else}
              <Button variant="secondary" onclick={openLoginScreen}>Fazer login</Button>
            {/if}
            <button
              type="button"
              class="danger-reset-btn"
              onclick={() => {
                confirmResetModalOpen = true;
              }}
            >
              Apagar preferências
            </button>
          </div>

          <div class="sector-readonly-row" role="status">
            <span class="field-label" style="margin:0;">SETOR</span>
            <strong class="sector-readonly-value">{currentSectorLabel}</strong>
          </div>
        </Card>

        <Card
          title="Janela"
          badge={isSavedSlotAnchor ? `Slot ${$prefs.anchor.slice(5)}` : $prefs.anchor === 'top-center' ? 'Topo' : 'Livre'}
          description={$prefs.showHelp ? 'Defina a posição do Janus e o comportamento ao interagir.' : ''}
        >
          <div class="anchor-mode-grid anchor-mode-grid-3">
            <button
              type="button"
              class={['anchor-mode-btn', $prefs.anchor === 'custom' && !showSavedSlots && 'active']}
              onclick={() => {
                showSavedSlots = false;
                void handleAnchorChange('custom');
              }}
            >
              <strong>Onde eu deixar</strong>
            </button>
            <button
              type="button"
              class={['anchor-mode-btn', $prefs.anchor === 'top-center' && !showSavedSlots && 'active']}
              onclick={() => {
                showSavedSlots = false;
                void handleAnchorChange('top-center');
              }}
            >
              <strong>Topo central</strong>
            </button>
            <button
              type="button"
              class={['anchor-mode-btn', (showSavedSlots || isSavedSlotAnchor) && 'active']}
              onclick={() => void activateSavedPositionsMode()}
            >
              <strong>Posição salva</strong>
            </button>
          </div>

          {#if showSavedSlots || isSavedSlotAnchor}
            <div class="slots-list" style="margin-top:8px;">
              {#each [0, 1, 2] as idx (idx)}
                <div class={['slot-row', $prefs.anchor === `slot-${idx + 1}` && 'active']}>
                  <div class="slot-info">
                    <strong>Slot {idx + 1}</strong>
                    <span>
                      {#if $prefs.positionSlots[idx]}
                        Salvo ({$prefs.positionSlots[idx]?.x}, {$prefs.positionSlots[idx]?.y})
                      {:else}
                        Vazio
                      {/if}
                    </span>
                  </div>
                  <div class="slot-actions">
                    <Button
                      variant="secondary"
                      style="width:auto;padding:5px 9px;font-size:11px;"
                      onclick={() => void savePositionSlot(idx as 0 | 1 | 2)}
                    >
                      Salvar
                    </Button>
                    {#if $prefs.positionSlots[idx]}
                      <Button
                        variant={$prefs.anchor === `slot-${idx + 1}` ? 'primary' : 'secondary'}
                        style="width:auto;padding:5px 9px;font-size:11px;"
                        onclick={() => void usePositionSlot(idx as 0 | 1 | 2)}
                      >
                        {$prefs.anchor === `slot-${idx + 1}` ? 'Ativo' : 'Usar'}
                      </Button>
                      <Button
                        variant="ghost"
                        style="width:auto;padding:5px 7px;font-size:11px;"
                        aria-label={`Limpar Slot ${idx + 1}`}
                        onclick={() => clearPositionSlot(idx as 0 | 1 | 2)}
                      >
                        ×
                      </Button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}

          <div class="clean-toggles-group" style="margin-top:8px;">
            <label class="toggle">
              <span>
                <strong>Fixar painel</strong>
                {#if $prefs.showHelp}
                  <small>Mantém o Janus visível sobre outras janelas.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.pinned}
                onchange={(e) => void togglePinnedPref((e.currentTarget as HTMLInputElement).checked)}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Modo compacto</strong>
                {#if $prefs.showHelp}
                  <small>Recolhe para a barra compacta ao tirar o mouse. Desative para manter aberto.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.hover}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.hover = checked;
                  });
                  if (!checked && !$radialShown) void setCompact(false);
                }}
              />
            </label>
          </div>
        </Card>

        <Card
          title="Menus do painel"
          description={$prefs.showHelp ? 'Escolha quais abas e plugins ficam visíveis no painel.' : ''}
        >
          <div class="clean-toggles-group">
            <label class="toggle">
              <span>
                <strong>Vision</strong>
                {#if $prefs.showHelp}
                  <small>Leitura automática de lote e construção no GeoSystem (Vincular Cadastro).</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.showVision}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.showVision = checked;
                  });
                  if (!checked && $activePage === 'vision') showPage('divergences');
                }}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Divergências</strong>
                {#if $prefs.showHelp}
                  <small>Lista e filtro das divergências do projeto.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.showDivergences}
                onchange={(e) => {
                  updatePrefs((p) => {
                    p.showDivergences = (e.currentTarget as HTMLInputElement).checked;
                  });
                  showPage($activePage);
                }}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Parâmetros</strong>
                {#if $prefs.showHelp}
                  <small>Critérios e orientações do projeto.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.showParameters}
                onchange={(e) => {
                  updatePrefs((p) => {
                    p.showParameters = (e.currentTarget as HTMLInputElement).checked;
                  });
                  showPage($activePage);
                }}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Check</strong>
                {#if $prefs.showHelp}
                  <small>Auditoria de CSV, relatórios PDF e Panorama do projeto.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.showOficina}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.showOficina = checked;
                  });
                  if (!checked && $activePage === 'oficina') showPage('divergences');
                }}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Ajuda</strong>
                {#if $prefs.showHelp}
                  <small>Busca inteligente de dúvidas, exemplos práticos e casos de construção.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.showAjuda}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.showAjuda = checked;
                  });
                  if (!checked && $activePage === 'ajuda') showPage('divergences');
                }}
              />
            </label>
            {#if $pluginStatus.installed}
              <label class="toggle">
                <span>
                  <strong>{$pluginStatus.layout?.name || 'Menu circular'}</strong>
                  {#if $prefs.showHelp}
                    <small>Navegação em menu circular.</small>
                  {/if}
                </span>
                <input
                  type="checkbox"
                  checked={$pluginStatus.enabled}
                  disabled={$pluginStatus.busy}
                  onchange={(e) => onPluginOperate('toggle', (e.currentTarget as HTMLInputElement).checked)}
                />
              </label>
            {/if}
            {#if $janusAiStatus.installed}
              <label class="toggle">
                <span>
                  <strong>JanusAI</strong>
                  {#if $prefs.showHelp}
                    <small>Central experimental de agentes geoespaciais.</small>
                  {/if}
                </span>
                <input
                  type="checkbox"
                  checked={$janusAiStatus.enabled}
                  disabled={$janusAiStatus.busy}
                  onchange={(e) => onJanusAiOperate('toggle', (e.currentTarget as HTMLInputElement).checked)}
                />
              </label>
            {/if}
            {#each $installedModules as mod (mod.id)}
              <label class="toggle">
                <span>
                  <strong>{mod.manifest.name}</strong>
                  {#if $prefs.showHelp && mod.manifest.description}
                    <small>{mod.manifest.description}</small>
                  {/if}
                </span>
                <input
                  type="checkbox"
                  checked={mod.enabled}
                  onchange={(e) => onModuleToggle(mod.id, (e.currentTarget as HTMLInputElement).checked)}
                />
              </label>
            {/each}
          </div>
        </Card>

        <Card title="Atualizações">
          <label class="toggle">
            <span><strong>Verificar e baixar ao abrir</strong></span>
            <input
              type="checkbox"
              checked={$updaterStatus.automatic}
              disabled={!$updaterStatus.supported || $updaterStatus.busy}
              onchange={(e) => onToggleAutoUpdate((e.currentTarget as HTMLInputElement).checked)}
            />
          </label>
          <p class="small" role="status">{$updaterStatus.message}</p>
          <div class="position-buttons">
            <Button
              variant="secondary"
              disabled={!$updaterStatus.supported || $updaterStatus.busy}
              onclick={onCheckUpdate}
            >
              Verificar agora
            </Button>
            {#if $updaterStatus.ready}
              <Button variant="primary" style="width:auto;" disabled={$updaterStatus.busy} onclick={onApplyUpdate}>
                Atualizar e reabrir
              </Button>
            {/if}
          </div>
        </Card>

        <Card
          title="Diagnóstico e logs"
          badge={`${getLogCount()} eventos`}
          description={$prefs.showHelp ? 'Exporte os registros técnicos do Janus para facilitar a análise de bugs.' : ''}
        >
          <div class="position-buttons">
            <Button variant="secondary" disabled={logExportBusy} onclick={() => void handleExportLogs()}>
              Exportar logs (.txt)
            </Button>
            <Button variant="ghost" disabled={logExportBusy} onclick={() => void handleCopyLogs()}>
              Copiar logs
            </Button>
          </div>
          {#if logExportMsg}
            <p class="small" role="status" style="margin:7px 0 0;word-break:break-word;">{logExportMsg}</p>
          {/if}
        </Card>
      {:else if $settingsSection === 'appearance'}
        <Card title="Visual" badge={$prefs.theme === 'dark' ? 'Escuro' : 'Claro'}>
          <div class="clean-toggles-group">
            <label class="toggle">
              <span>
                <strong>Tema escuro</strong>
                {#if $prefs.showHelp}
                  <small>Alterna entre o tema claro suave e o tema escuro.</small>
                {/if}
              </span>
              <input
                id="settings-dark-toggle"
                type="checkbox"
                checked={$prefs.theme === 'dark'}
                onchange={(e) => setTheme((e.currentTarget as HTMLInputElement).checked ? 'dark' : 'light')}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Cantos arredondados</strong>
                {#if $prefs.showHelp}
                  <small>Desative para usar cantos quadrados retos.</small>
                {/if}
              </span>
              <input
                id="rounded-corners-toggle"
                type="checkbox"
                checked={$prefs.corners === 'rounded'}
                onchange={(e) => setCornerMode((e.currentTarget as HTMLInputElement).checked ? 'rounded' : 'square')}
              />
            </label>
          </div>

          <label class="range-label" for="opacity" style="display:flex;justify-content:space-between;font-size:11px;margin-top:10px;font-weight:700;color:var(--ink-secondary);">
            <span>Opacidade</span>
            <output>{$prefs.opacity}%</output>
          </label>
          <input
            id="opacity"
            type="range"
            min="25"
            max="100"
            value={$prefs.opacity}
            oninput={(e) =>
              updatePrefs(
                (p) => {
                  p.opacity = Number((e.currentTarget as HTMLInputElement).value);
                },
                false
              )}
            onchange={() => void savePrefs()}
          />
        </Card>

        <Card title="Fontes" badge={FONT_PRESETS.find((f) => f.id === $prefs.fontPreset)?.label ?? 'Padrão'}>
          <select
            id="settings-font-preset"
            aria-label="Fonte da interface"
            value={$prefs.fontPreset}
            onchange={(e) => setFontPreset((e.currentTarget as HTMLSelectElement).value as FontPreset)}
          >
            {#each FONT_PRESETS as preset (preset.id)}
              <option value={preset.id}>{preset.label}</option>
            {/each}
          </select>

          <div style="margin-top:10px;">
            <FontsPanel {onSelectFont} {onRestoreFont} />
          </div>
        </Card>

        <Card title="Experiência">
          <div class="clean-toggles-group">
            <label class="toggle">
              <span>
                <strong>Personagem animado</strong>
                {#if $prefs.showHelp}
                  <small>Desligue para ocultar o Janus e centralizar o nome no cabeçalho.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.assistant}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.assistant = checked;
                  });
                  void tauriService.setTracking(checked);
                  if (checked) reactMascot('wave', 'wave');
                }}
              />
            </label>
            <label class="toggle">
              <span>
                <strong>Sons</strong>
                {#if $prefs.showHelp}
                  <small>Reações sonoras sintetizadas ao abrir, copiar, buscar e interagir.</small>
                {/if}
              </span>
              <input
                type="checkbox"
                checked={$prefs.sound}
                onchange={(e) => {
                  const checked = (e.currentTarget as HTMLInputElement).checked;
                  updatePrefs((p) => {
                    p.sound = checked;
                  });
                  if (checked) reactMascot('happy', 'connected');
                }}
              />
            </label>
            <label class="toggle settings-hover-help">
              <span>
                <strong>Mostrar ajudas</strong>
                <small class={['settings-hover-hint', $prefs.showHelp && 'always-shown']}>
                  Exibe dicas de atalhos e descrições em todo o aplicativo.
                </small>
              </span>
              <input
                type="checkbox"
                checked={$prefs.showHelp}
                onchange={(e) =>
                  updatePrefs((p) => {
                    p.showHelp = (e.currentTarget as HTMLInputElement).checked;
                  })}
              />
            </label>
          </div>
        </Card>
      {:else if $settingsSection === 'shortcuts'}
        <Card title="Teclado" badge={$prefs.prefix === 'Control+Shift' ? 'Ctrl + Shift' : 'Alt + Shift'}>
          <label class="toggle">
            <span>
              <strong>Atalhos globais</strong>
              {#if $prefs.showHelp}
                <small>{tauriService.isNative ? 'Usar mesmo em outro programa.' : 'Disponíveis no aplicativo Windows.'}</small>
              {/if}
            </span>
            <input
              type="checkbox"
              checked={$prefs.shortcuts}
              disabled={!tauriService.isNative}
              onchange={async (e) => {
                updatePrefs((p) => {
                  p.shortcuts = (e.currentTarget as HTMLInputElement).checked;
                });
                await configureAppShortcuts();
              }}
            />
          </label>

          <label class="field-label" for="prefix">COMBINAÇÃO</label>
          <select
            id="prefix"
            value={$prefs.prefix}
            disabled={!tauriService.isNative}
            onchange={async (e) => {
              updatePrefs((p) => {
                p.prefix = (e.currentTarget as HTMLSelectElement).value;
              });
              await configureAppShortcuts();
            }}
          >
            <option value="Control+Shift">Ctrl + Shift</option>
            <option value="Alt+Shift">Alt + Shift</option>
          </select>

          {#if $prefs.showHelp}
            <p class="small">
              1 a 9 abre as categorias 1 a 9; 0 abre a categoria 10. Clique no atalho de um grupo para personalizar.
            </p>
          {/if}

          <dl class="shortcut-reference">
            <div><dt>Painel</dt><dd>Ctrl + Shift + D</dd></div>
            <div><dt>Chat</dt><dd>Ctrl + Shift + Espaço</dd></div>
            <div><dt>Pesquisa</dt><dd>Ctrl + Shift + F</dd></div>
          </dl>

          {#if $shortcutError}
            <p class="error" role="alert">{$shortcutError}</p>
          {/if}
        </Card>

        <Card
          title="Atalhos rápidos por divergência (1 a 0)"
          badge={$activeCity.name ? projectLabel($activeCity.name) : 'Sem projeto'}
          description={$prefs.showHelp
            ? 'Escolha rapidamente qual divergência corresponde a cada atalho numérico. Divergências sem atalho continuam aparecendo na lista.'
            : ''}
        >
          {#if !$groups.length}
            <p class="small" style="margin:0;">Cadastre ou selecione um projeto com divergências para mapear os atalhos.</p>
          {:else}
            <div class="settings-quick-toolbar">
              <button type="button" onclick={() => void fillFirstTenQuickSlots()}>
                Preencher 10 primeiras
              </button>
              <button type="button" onclick={() => void clearAllQuickShortcuts()}>
                Limpar todos
              </button>
            </div>
            <div class="settings-quick-slots">
              {#each QUICK_SHORTCUT_KEYS as slotKey (slotKey)}
                <div class={['settings-quick-row', Boolean(activeQuickSlots[slotKey]) && 'assigned']}>
                  <kbd class="settings-quick-kbd">{prefixDisplayLabel} + {slotKey}</kbd>
                  <select
                    aria-label={`Divergência do atalho ${prefixDisplayLabel} + ${slotKey}`}
                    value={activeQuickSlots[slotKey] || ''}
                    onchange={(e) =>
                      void assignSettingsQuickSlot(slotKey, (e.currentTarget as HTMLSelectElement).value)}
                  >
                    <option value="">— Sem atalho —</option>
                    {#each $groups as g (g.id)}
                      <option value={g.name}>{g.number}. {g.name}</option>
                    {/each}
                  </select>
                </div>
              {/each}
            </div>
          {/if}
        </Card>

        <Card title="Menu de seleção">
          <label class="toggle">
            <span>
              <strong>Orientações nos atalhos</strong>
              {#if $prefs.showHelp}
                <small>Exibe as instruções abaixo do título ao abrir uma categoria pelo teclado.</small>
              {/if}
            </span>
            <input
              type="checkbox"
              checked={$prefs.showPickerGuidance}
              onchange={(e) =>
                updatePrefs((p) => {
                  p.showPickerGuidance = (e.currentTarget as HTMLInputElement).checked;
                })}
            />
          </label>
        </Card>
      {:else if $settingsSection === 'agent'}
        <Card
          title="Agente"
          badge={$connectedAgent ? 'Ativo' : 'Opcional'}
          description={$prefs.showHelp ? 'Opcional. Escolha o formato da API, informe o modelo e confirme para testar a conexão.' : ''}
        >
          <label class="field-label" for="agent-provider">PROVEDOR / FORMATO</label>
          <select
            id="agent-provider"
            value={agentProvider}
            disabled={$aiBusy}
            onchange={(e) => changeProvider(e.currentTarget.value)}
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic Claude</option>
            <option value="groq">Groq Cloud</option>
            <option value="ollama">Ollama · local, sem chave</option>
            <option value="compatible">API compatível com Chat Completions</option>
          </select>

          <label class="field-label" for="agent-url">URL BASE DA API</label>
          <input
            id="agent-url"
            maxlength="500"
            readonly={agentProvider !== 'compatible'}
            placeholder="https://seu-provedor.example/v1"
            disabled={$aiBusy}
            oninput={() => {
              agentKey = '';
              models = [];
            }}
            bind:value={agentUrl}
          />
          {#if $prefs.showHelp}
            <p class="small">
              {agentProvider === 'ollama'
                ? 'Abra o Ollama e baixe um modelo de conversa com suporte a ferramentas.'
                : agentProvider === 'gemini'
                  ? 'Use uma chave da Gemini API criada no Google AI Studio. Liste os modelos antes de testar.'
                  : providerFormatHelp(agentProvider)}
            </p>
          {/if}
          {#if agentProvider !== 'ollama'}
            <label class="field-label" for="agent-key">CHAVE API</label>
            <input
              id="agent-key"
              type="password"
              autocomplete="off"
              placeholder="Cole a chave do provedor selecionado"
              disabled={$aiBusy}
              oninput={() => {
                models = [];
              }}
              bind:value={agentKey}
            />
          {/if}
          <div style="margin-top:8px;">
            <Button variant="secondary" disabled={$aiBusy} onclick={() => void listModels()}>Listar modelos</Button>
          </div>
          {#if models.length}
            <select
              aria-label="Escolher modelo do catálogo"
              style="margin-top:8px;"
              value={agentModel}
              onchange={(e) => {
                agentModel = e.currentTarget.value;
              }}
            >
              <option value="">Escolha um modelo</option>
              {#each models as id}<option value={id}>{id}</option>{/each}
            </select>
          {/if}

          <label class="field-label" for="agent-model">MODELO</label>
          <input
            id="agent-model"
            maxlength="160"
            placeholder="Identificador do modelo no provedor"
            bind:value={agentModel}
          />

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">
            <div>
              <label class="field-label" style="margin-top:0;" for="agent-temperature">TEMPERATURA (0–2)</label>
              <input
                id="agent-temperature"
                type="number"
                min="0"
                max="2"
                step="0.1"
                placeholder="0.2"
                bind:value={agentTemperature}
              />
            </div>
            <div>
              <label class="field-label" style="margin-top:0;" for="agent-max-tokens">MÁX. TOKENS</label>
              <input
                id="agent-max-tokens"
                type="number"
                min="64"
                max="65536"
                step="1"
                placeholder="2048"
                bind:value={agentMaxTokens}
              />
            </div>
          </div>

          <div style="display:flex;gap:8px;margin-top:12px;">
            <Button variant="primary" disabled={$aiBusy} onclick={() => void handleConnectAi()}>
              Confirmar e conectar
            </Button>
            <Button
              variant="secondary"
              style="width:auto;padding:0 10px;flex-shrink:0;"
              disabled={$aiBusy}
              onclick={() => void handleTestAi()}
            >
              Testar
            </Button>
            <Button
              variant="secondary"
              style="width:38px;padding:0;flex-shrink:0;"
              disabled={$aiBusy}
              aria-label="Remover conexão IA"
              title={$prefs.showHelp ? 'Remover conexão IA' : undefined}
              onclick={() => void handleRemoveAi()}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" />
              </svg>
            </Button>
          </div>

          <p class="small" role="status">{$aiStatusMessage}</p>
        </Card>
      {/if}
    </div>
  {/key}
</Modal>

{#if confirmResetModalOpen}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="reset-confirm-backdrop"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="reset-confirm-title"
    aria-describedby="reset-confirm-desc"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) confirmResetModalOpen = false;
    }}
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        confirmResetModalOpen = false;
      }
    }}
  >
    <div class="reset-confirm-dialog animate-pop">
      <div class="reset-confirm-icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
        </svg>
      </div>
      <h3 id="reset-confirm-title">Tem certeza que deseja apagar as preferências?</h3>
      <p id="reset-confirm-desc">
        Todas as suas personalizações locais serão restauradas ao padrão inicial do Janus.
      </p>
      <div class="reset-confirm-actions">
        <button type="button" class="reset-confirm-danger" onclick={handleConfirmResetPreferences}>
          Apagar preferências
        </button>
        <button
          type="button"
          class="reset-confirm-cancel"
          onclick={() => {
            confirmResetModalOpen = false;
          }}
        >
          Cancelar
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .settings-tab-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
  }

  .settings-section-pane {
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: settingsPaneEnter 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  @keyframes settingsPaneEnter {
    from {
      opacity: 0;
      transform: translateY(7px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .clean-toggles-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .clean-toggles-group :global(.toggle) {
    padding: 7px 10px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid transparent;
    transition: background 0.18s ease, border-color 0.18s ease;
  }

  .clean-toggles-group :global(.toggle:hover) {
    border-color: var(--border-control);
    background: var(--surface-card);
  }

  .account-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
  }

  .account-badge-wrap {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .account-avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 12.5px;
    font-weight: 800;
    color: #fff;
    background: linear-gradient(135deg, #2d6288 0%, #4b89b4 100%);
    box-shadow: 0 3px 8px rgba(45, 98, 136, 0.24);
    flex-shrink: 0;
  }

  .account-identity {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .account-identity strong {
    font-size: 12.5px;
    color: var(--ink-primary);
  }

  .account-identity span {
    font-size: 10.5px;
    color: var(--ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .prefs-status-pill {
    font-size: 9.5px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: var(--radius-pill);
    white-space: nowrap;
  }

  .prefs-status-pill.saved {
    background: rgba(60, 110, 89, 0.14);
    color: var(--success);
  }

  .prefs-status-pill.saving {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .account-actions-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 10px;
  }

  .danger-reset-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(200, 48, 35, 0.38);
    background: rgba(200, 48, 35, 0.1);
    color: #c62828;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.18s ease, border-color 0.18s ease, transform 0.14s ease;
  }

  :global([data-theme='dark']) .danger-reset-btn {
    background: rgba(229, 83, 75, 0.16);
    border-color: rgba(229, 83, 75, 0.45);
    color: #ff7b72;
  }

  .danger-reset-btn:hover {
    background: #c62828;
    border-color: #c62828;
    color: #ffffff;
  }

  :global([data-theme='dark']) .danger-reset-btn:hover {
    background: #d3382f;
    border-color: #d3382f;
    color: #ffffff;
  }

  .sector-readonly-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 11px;
    padding-top: 9px;
    border-top: 1px solid var(--border-subtle);
  }

  .sector-readonly-value {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 3px 10px;
    border-radius: var(--radius-pill);
  }

  .settings-hover-help .settings-hover-hint {
    display: block;
    max-height: 0;
    opacity: 0;
    overflow: hidden;
    margin-top: 0;
    transition: max-height 0.24s ease, opacity 0.2s ease, margin-top 0.2s ease;
  }

  .settings-hover-help:hover .settings-hover-hint,
  .settings-hover-help:focus-within .settings-hover-hint,
  .settings-hover-help .settings-hover-hint.always-shown {
    max-height: 44px;
    opacity: 1;
    margin-top: 3px;
  }

  .anchor-mode-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin-top: 4px;
  }

  .anchor-mode-grid-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .anchor-mode-grid-3 .anchor-mode-btn {
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 9px 6px;
  }

  .anchor-mode-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 9px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    cursor: pointer;
    text-align: left;
    transition: border-color 0.2s ease, background 0.2s ease, transform 0.15s ease;
  }

  .anchor-mode-btn strong {
    font-size: 11px;
    font-weight: 700;
  }

  .anchor-mode-btn:hover {
    border-color: var(--accent);
    transform: translateY(-1px);
  }

  .anchor-mode-btn.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .anchor-mode-btn.active strong {
    color: var(--accent);
  }

  .slots-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin-top: 4px;
  }

  .slot-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card);
  }

  .slot-row.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .slot-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .slot-info strong {
    font-size: 11.5px;
    color: var(--ink-primary);
  }

  .slot-info span {
    font-size: 10px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .slot-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  /* Dedicated Red vs White-with-blue-border Confirmation Screen */
  .reset-confirm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 65;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(18, 28, 38, 0.48);
    backdrop-filter: blur(4px);
  }

  .reset-confirm-dialog {
    width: 100%;
    max-width: 360px;
    background: var(--surface-modal);
    color: var(--ink-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-modal);
    padding: 20px 18px 18px;
    box-shadow: 0 20px 54px rgba(10, 20, 32, 0.36);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .reset-confirm-icon {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(200, 48, 35, 0.12);
    color: #c83023;
    margin-bottom: 2px;
  }

  .reset-confirm-dialog h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 800;
    line-height: 1.3;
    color: var(--ink-primary);
  }

  .reset-confirm-dialog p {
    margin: 0 0 6px;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--ink-muted);
  }

  .reset-confirm-actions {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
    margin-top: 4px;
  }

  .reset-confirm-danger {
    padding: 9px 12px;
    border-radius: var(--radius-md);
    border: 1.5px solid #c83023;
    background: #c83023;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(200, 48, 35, 0.25);
    transition: background 0.18s ease, transform 0.14s ease;
  }

  .reset-confirm-danger:hover {
    background: #b02519;
    border-color: #b02519;
    transform: translateY(-1px);
  }

  .reset-confirm-cancel {
    padding: 9px 12px;
    border-radius: var(--radius-md);
    border: 1.5px solid #2b6cb0;
    background: #ffffff;
    color: #2b6cb0;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.18s ease, border-color 0.18s ease, transform 0.14s ease;
  }

  .reset-confirm-cancel:hover {
    background: #f0f7ff;
    border-color: #1e5288;
    color: #1e5288;
    transform: translateY(-1px);
  }

  .settings-quick-toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    margin-bottom: 7px;
  }

  .settings-quick-toolbar button {
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .settings-quick-toolbar button:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .settings-quick-slots {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .settings-quick-row {
    display: grid;
    grid-template-columns: 108px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-subtle);
  }

  .settings-quick-row.assigned {
    border-color: rgba(45, 98, 136, 0.35);
    background: var(--surface-card);
  }

  .settings-quick-row select {
    margin: 0;
    padding: 5px 8px;
    font-size: 11px;
  }

  .settings-quick-kbd {
    font-size: 10px;
    font-weight: 700;
    padding: 4px 6px;
    text-align: center;
    border-radius: var(--radius-xs);
    background: var(--accent);
    color: var(--accent-ink);
    white-space: nowrap;
  }
</style>
