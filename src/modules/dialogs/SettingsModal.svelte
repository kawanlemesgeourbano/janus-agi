<script lang="ts">
  import Modal from '../../components/common/Modal.svelte';
  import Card from '../../components/common/Card.svelte';
  import Button from '../../components/common/Button.svelte';
  import FontsPanel from '../fonts/FontsPanel.svelte';
  import type { FontRole } from '../fonts/fonts';
  import { connectAiAgent, disconnectAiAgent, PROVIDER_DEFAULTS, providerFormatHelp, testAiConnection } from '../ai/ai';
  import { agentLabel } from '../../models/interaction-model.mjs';
  import { tauriService } from '../../services/tauri';
  import {
    FONT_PRESETS,
    SECTORS,
    type FontPreset,
    type SettingsSection
  } from '../../app/config';
  import { installedModules } from '../plugins/registry';
  import {
    activeModal,
    activePage,
    aiBusy,
    aiStatusMessage,
    authUser,
    configureAppShortcuts,
    connectedAgent,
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
  const presets: Record<string,string> = {groq:'https://api.groq.com/openai/v1', ollama:'http://127.0.0.1:11434/v1'};
  let models = $state<string[]>([]);
  function changeProvider(next:string) {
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
      const result = await tauriService.aiListModels(buildAgentDraft(),agentKey.trim() || null,$prefs.geminiModel);
      models = result;
      if (!agentModel && result.length === 1) agentModel = result[0];
      aiStatusMessage.set(`${result.length} modelo(s) listado(s). Escolha um modelo de conversa e clique em Testar.`);
    } catch (e) { aiStatusMessage.set(String(e)); }
    finally { aiBusy.set(false); }
  }
  let agentUrl = $state(PROVIDER_DEFAULTS.gemini);
  let agentKey = $state('');
  let agentModel = $state('gemini-flash-latest');
  let agentTemperature = $state('0.2');
  let agentMaxTokens = $state('2048');
  let confirmReset = $state(false);
  let showSavedSlots = $state(false);
  let nameDraft = $state('');

  let open = $derived($activeModal === 'settings');
  let isSavedSlotAnchor = $derived($prefs.anchor.startsWith('slot-'));
  let currentSectorLabel = $derived(
    SECTORS.find((s) => s.id === ($authUser?.adminSector || $prefs.sector || 'producao'))?.label ?? 'Produção'
  );
  let accountDisplayName = $derived(
    ($prefs.name || $authUser?.displayName || $systemName || 'Usuário local').trim()
  );

  $effect(() => {
    if (open) {
      confirmReset = false;
      showSavedSlots = $prefs.anchor.startsWith('slot-');
      nameDraft = $prefs.name;
      const cfg = $connectedAgent ?? {
        provider: 'gemini',
        baseUrl: PROVIDER_DEFAULTS.gemini,
        model: $prefs.geminiModel
      };
      agentProvider = Object.keys(presets).find(k => presets[k] === cfg.baseUrl) ?? cfg.provider;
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
    confirmReset = false;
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
</script>

<Modal
  {open}
  id="preferences"
  title="Configurações"
  closeLabel="Fechar configurações"
  maxWidth="480px"
  onclose={closeModal}
>
  {#snippet headerExtra()}
    <div class="settings-nav" role="tablist" aria-label="Grupos de configurações" style="padding:10px 0 0;border:0;">
      {#each [
        ['general', 'Geral'],
        ['appearance', 'Aparência'],
        ['shortcuts', 'Atalhos'],
        ['agent', 'Agente']
      ] as [id, label] (id)}
        <button
          id={`settings-${id}-tab`}
          type="button"
          role="tab"
          aria-selected={$settingsSection === id}
          tabindex={$settingsSection === id ? 0 : -1}
          onclick={() => settingsSection.set(id as SettingsSection)}
          onkeydown={(e) => handleSectionKeydown(e, id as SettingsSection)}
        >
          {label}
        </button>
      {/each}
    </div>
  {/snippet}

  <div style="display:flex;flex-direction:column;gap:10px;">
    {#if $settingsSection === 'general'}
      <Card title="Conta">
        <div class="account-summary">
          <div class="account-identity">
            <strong>{accountDisplayName}</strong>
            {#if $authUser}
              <span>{$authUser.email}</span>
            {:else}
              <span>Conta local</span>
            {/if}
          </div>
          {#if $authUser}
            <span class={['prefs-status-pill', $prefsSaved ? 'saved' : 'saving']} role="status">
              {$prefsSaved ? 'Preferências salvas' : 'Salvando…'}
            </span>
          {/if}
        </div>

        <div class="position-buttons">
          {#if $authUser}
            <Button variant="secondary" onclick={() => void signOutAccount()}>Sair da conta</Button>
          {:else}
            <Button variant="secondary" onclick={openLoginScreen}>Fazer login</Button>
          {/if}
          {#if confirmReset}
            <Button
              variant="primary"
              onclick={() => {
                confirmReset = false;
                void resetAllPreferences();
              }}
            >
              Confirmar reset
            </Button>
            <Button variant="ghost" onclick={() => (confirmReset = false)}>Cancelar</Button>
          {:else}
            <Button variant="ghost" onclick={() => (confirmReset = true)}>Apagar preferências</Button>
          {/if}
        </div>
      </Card>

      <Card title="Perfil e setor">
        <label class="field-label" style="margin-top:2px;" for="user-name">NOME DE EXIBIÇÃO</label>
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

        <div class="sector-readonly-row" role="status">
          <span class="field-label" style="margin:0;">SETOR</span>
          <strong class="sector-readonly-value">{currentSectorLabel}</strong>
        </div>
      </Card>

      <Card
        title="Janela"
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
            onclick={() => {
              showSavedSlots = true;
            }}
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
                  <span>{$prefs.positionSlots[idx] ? 'Salvo' : 'Vazio'}</span>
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

        <div style="margin-top:8px;">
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
              <strong>Recolher automaticamente</strong>
              {#if $prefs.showHelp}
                <small>Volta à barra compacta ao tirar o mouse. Desative para manter aberto.</small>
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
            <strong>Check e Guias</strong>
            {#if $prefs.showHelp}
              <small>Auditoria de CSV e consulta offline de manuais.</small>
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
            <strong>Vision</strong>
            {#if $prefs.showHelp}
              <small>Leitura local de áreas por captura de tela.</small>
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
        {#if $pluginStatus.installed}
          <label class="toggle">
            <span>
              <strong>{$pluginStatus.layout?.name || 'Menu circular'}</strong>
              {#if $prefs.showHelp}
                <small>Plugin de navegação em menu circular.</small>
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
                <small>Central de agentes geoespaciais e ponte QGIS.</small>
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
    {:else if $settingsSection === 'appearance'}
      <Card title="Visual">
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

        <label class="range-label" for="opacity" style="display:flex;justify-content:space-between;font-size:11px;margin-top:10px;">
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

      <Card title="Fontes">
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

      <Card title="Personalização">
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
      </Card>
    {:else if $settingsSection === 'shortcuts'}
      <Card title="Teclado">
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
          oninput={() => { agentKey = ''; models = []; }}
          bind:value={agentUrl}
        />
        <p class="small">{agentProvider === 'ollama' ? 'Abra o Ollama e baixe um modelo de conversa com suporte a ferramentas.' : agentProvider === 'gemini' ? 'Use uma chave da Gemini API criada no Google AI Studio. Liste os modelos antes de testar.' : providerFormatHelp(agentProvider)}</p>
        {#if agentProvider !== 'ollama'}

        <label class="field-label" for="agent-key">CHAVE API</label>
        <input
          id="agent-key"
          type="password"
          autocomplete="off"
          placeholder="Cole a chave do provedor selecionado"
          disabled={$aiBusy}
          oninput={() => { models = []; }}
          bind:value={agentKey}
        />
        {/if}
        <Button variant="secondary" disabled={$aiBusy} onclick={() => void listModels()}>Listar modelos</Button>
        {#if models.length}
          <select aria-label="Escolher modelo do catálogo" value={agentModel} onchange={(e) => {agentModel=e.currentTarget.value;}}>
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

      <Card title="Recepção">
        <label class="toggle">
          <span><strong>Recepção criativa com IA</strong></span>
          <input
            type="checkbox"
            checked={$prefs.autoGreeting}
            onchange={(e) =>
              updatePrefs((p) => {
                p.autoGreeting = (e.currentTarget as HTMLInputElement).checked;
              })}
          />
        </label>
      </Card>
    {/if}
  </div>
</Modal>

<style>
  .account-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
    flex-wrap: wrap;
  }

  .account-identity {
    display: flex;
    flex-direction: column;
    gap: 2px;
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
    margin-top: 6px;
  }

  .anchor-mode-grid-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .anchor-mode-grid-3 .anchor-mode-btn {
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 8px 6px;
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
    transition: border-color 0.2s ease, background 0.2s ease;
  }

  .anchor-mode-btn strong {
    font-size: 11px;
    font-weight: 700;
  }

  .anchor-mode-btn:hover {
    border-color: var(--accent);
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
</style>
