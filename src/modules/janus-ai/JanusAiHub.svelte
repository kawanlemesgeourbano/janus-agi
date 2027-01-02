<script lang="ts">
  import { tick } from 'svelte';
  import Cadastro from './Cadastro.svelte';
  import { intent, lookup } from './cadastro.mjs';
  import ChatAnswer from '../ai/ChatAnswer.svelte';
  import Button from '../../components/common/Button.svelte';
  import Card from '../../components/common/Card.svelte';
  import Loading from '../../components/feedback/Loading.svelte';
  import GeoMapPreview from './GeoMapPreview.svelte';
  import { projectLabel } from '../../models/project-ui.mjs';
  import { agentLabel } from '../../models/interaction-model.mjs';
  import { TOOL_CATEGORIES } from '../../models/janus-ai-model.mjs';
  import { buildOperationalContext, sendAiMessage } from '../ai/ai';
  import { answerHelpQuestion, loadActiveHelpArticles } from '../ajuda/ajuda.mjs';
  import { Sound } from '../avatar/sound';
  import {
    appendJanusAiLog,
    clearJanusAiLogs,
    janusAiDiagnostics,
    janusAiLastRun,
    janusAiLastToolResult,
    janusAiLogs,
    janusAiQgisStatus,
    janusAiRunHistory,
    janusAiTools,
    recordJanusAiRun
  } from './janus-ai';
  import {
    tauriService,
    type AuditHistoryEntry,
    type GeoPreviewPayload,
    type JanusAiConfig,
    type JanusAiRunResult,
    type QgisStatusInfo
  } from '../../services/tauri';
  import { APP_VERSION, SECTORS } from '../../app/config';
  import {
    activeCity,
    activeGuidance,
    aiBusy,
    chatHistories,
    chatOpen,
    connectedAgent,
    janusAiStatus,
    prefs,
    radialShown,
    reactMascot,
    setMascotActivity
  } from '../../app/state';
  import { closeChat, openSettings, toggleMaximize } from '../../app/navigation';

  let {
    onServiceAction,
    onSaveConfig,
    onSetupVenv
  }: {
    onServiceAction: (action: 'start' | 'stop' | 'ping') => void;
    onSaveConfig: (config: JanusAiConfig) => void;
    onSetupVenv: (install?: boolean) => void;
    onInstallDeps?: () => void;
  } = $props();

  // Unified 4-pillar UX navigation:
  // 1. 'cadastro' -> PyQGIS cadastre routines (zero Python sidecar / API key needed)
  // 2. 'chat'     -> Conversational assistant + local /cadastro commands + Ajuda fallback
  // 3. 'analysis' -> GeoAgent 9 geospatial tools + live cartographic preview + divergence table
  // 4. 'setup'    -> QGIS Bridge, isolated Python environment, permissions & diagnostic drawers
  type HubTab = 'cadastro' | 'chat' | 'analysis' | 'setup';
  let activeTab = $state<HubTab>('cadastro');
  let splitMode = $state(true);
  let analysisSubView = $state<'tools' | 'results'>('tools');

  let routine = $state('lots');
  let searchId = $state('');
  let revision = $state(0);
  let dismissPythonBanner = $state(false);

  function prepareTotals(text: string) {
    question = text;
    includeContext = false;
    allowSummary = false;
    activeTab = 'chat';
  }

  const missingPython = $derived(!$janusAiStatus.environment.pythonCompatible);
  const needPythonSetup = $derived(
    tauriService.isNative &&
      !$janusAiStatus.sidecar.running &&
      (missingPython || !$janusAiStatus.environment.venvReady)
  );

  function handlePythonPillClick() {
    if (needPythonSetup) {
      dismissPythonBanner = false;
      activeTab = 'setup';
      return;
    }
    if (!$janusAiStatus.sidecar.running && !$janusAiStatus.busy) {
      onServiceAction('start');
    }
    activeTab = 'setup';
  }

  let selectedCategory = $state<string>('all');
  let question = $state('');
  let quickChat = $state(true);
  let allowSummary = $state(false);
  let connectionNotice = $state('');
  let partial = $state('');
  let streamingCity = $state('');
  let includeContext = $state(true);
  let transcriptEl: HTMLDivElement | undefined = $state();
  let runByMsgIndex = $state<Record<number, JanusAiRunResult>>({});

  // Geospatial data context inputs (standalone file or live QGIS layer)
  let sourcePath = $state('');
  let tablePath = $state('');
  let qgisLayerName = $state('');
  let selectedQgisProfile = $state('');
  let tolerancePct = $state('5');
  let toolBusy = $state(false);
  let qgisBusy = $state(false);
  let pendingExportConfirm = $state(false);
  let lastLoggedQgisState = '';

  // Map preview, results filtering, export format, and persistent audit history
  let mapPreview = $state<GeoPreviewPayload | null>(null);
  let selectedFeatureId = $state('');
  let resultQuery = $state('');
  let onlyDivergent = $state(false);
  let exportFormat = $state<'csv' | 'md' | 'geojson' | 'json' | 'gpkg'>('csv');
  let auditEntries = $state<AuditHistoryEntry[]>([]);

  // Local editable draft synced from persisted plugin config
  let draftProfile = $state<JanusAiConfig['permissionProfile']>('read_only');
  let draftPythonPath = $state('');
  let draftQgisPath = $state('');
  let draftTimeout = $state(60);

  $effect(() => {
    const cfg = $janusAiStatus.config;
    draftProfile = cfg.permissionProfile;
    draftPythonPath = cfg.pythonPath;
    draftQgisPath = cfg.qgisPath;
    draftTimeout = cfg.timeoutSeconds;
  });

  $effect(() => {
    if (tauriService.isNative && !$janusAiQgisStatus && !qgisBusy) {
      void refreshQgisStatus(false);
    }
  });

  function bridgeStateLabel(state: QgisStatusInfo['bridgeState'] | undefined): string {
    switch (state) {
      case 'qgis_not_installed':
        return 'QGIS não instalado';
      case 'qgis_closed':
        return 'QGIS fechado';
      case 'bridge_unknown':
        return 'Ponte não verificada';
      case 'bridge_disabled':
        return 'QGIS aberto · complemento desativado';
      case 'bridge_unavailable':
        return 'Ponte sem resposta';
      case 'connected':
        return 'QGIS conectado';
      case 'standalone':
        return 'Modo independente';
      default:
        return 'Verificando…';
    }
  }

  function libDiagLabel(key: string): string {
    const lib = $janusAiDiagnostics?.libraries?.[key];
    if (!lib) {
      return $janusAiStatus.sidecar.running ? 'Aguardando verificação' : 'Inicie o motor Python';
    }
    return lib.detail;
  }

  async function refreshQgisStatus(verbose = true, profileOverride?: string) {
    if (!tauriService.isNative || qgisBusy) return;
    qgisBusy = true;
    try {
      const targetProfile = (profileOverride ?? selectedQgisProfile).trim() || null;
      const info = await tauriService.janusAiQgisStatus(targetProfile);
      janusAiQgisStatus.set(info);
      if (!selectedQgisProfile && info.activeProfile) {
        selectedQgisProfile = info.activeProfile;
      }
      if (verbose || lastLoggedQgisState !== info.bridgeState) {
        lastLoggedQgisState = info.bridgeState;
        appendJanusAiLog('info', `QGIS [${bridgeStateLabel(info.bridgeState)}]: ${info.message}`);
      }
    } catch (e) {
      appendJanusAiLog('error', String(e));
    } finally {
      qgisBusy = false;
    }
  }

  async function installQgisBridge() {
    if (!tauriService.isNative || qgisBusy) return;
    qgisBusy = true;
    try {
      const targetProfile = selectedQgisProfile.trim() || $janusAiQgisStatus?.activeProfile || null;
      const info = await tauriService.janusAiInstallQgisBridge(targetProfile);
      janusAiQgisStatus.set(info);
      lastLoggedQgisState = info.bridgeState;
      appendJanusAiLog(
        info.discovery.ok ? 'success' : 'warn',
        info.discovery.message || info.message
      );
    } catch (e) {
      appendJanusAiLog('error', String(e));
    } finally {
      qgisBusy = false;
    }
  }

  async function loadMapPreview() {
    if (!tauriService.isNative || !$janusAiStatus.sidecar.running) {
      appendJanusAiLog('warn', 'Inicie o motor Python para carregar a prévia cartográfica.');
      activeTab = 'setup';
      return;
    }
    toolBusy = true;
    try {
      const data = await tauriService.janusAiPreviewLayer(
        sourcePath.trim() || null,
        qgisLayerName.trim() || null
      );
      mapPreview = data;
      activeTab = 'analysis';
      analysisSubView = 'results';
      appendJanusAiLog('success', `Mapa carregado: ${data.layer} (${data.returned_features} feições).`);
    } catch (e) {
      appendJanusAiLog('error', String(e));
    } finally {
      toolBusy = false;
    }
  }

  async function refreshAuditHistory() {
    if (!tauriService.isNative || !$janusAiStatus.sidecar.running) return;
    try {
      const res = await tauriService.janusAiAuditHistory();
      auditEntries = res.entries ?? [];
    } catch (e) {
      appendJanusAiLog('warn', String(e));
    }
  }

  async function executeTool(toolName: string, confirmed = false) {
    if (toolBusy) return;
    if (!tauriService.isNative || !$janusAiStatus.sidecar.running) {
      appendJanusAiLog('warn', 'Inicie o motor Python local antes de executar ferramentas geoespaciais.');
      activeTab = 'setup';
      return;
    }
    if (toolName === 'export_results' && !confirmed) {
      pendingExportConfirm = true;
      return;
    }
    pendingExportConfirm = false;
    toolBusy = true;
    appendJanusAiLog('info', `Executando ferramenta: ${toolName}…`);
    try {
      const args: Record<string, unknown> = {};
      if (sourcePath.trim()) args.source_path = sourcePath.trim();
      if (qgisLayerName.trim()) args.layer_name = qgisLayerName.trim();
      if (tablePath.trim()) args.table_path = tablePath.trim();
      const tol = Number(tolerancePct);
      if (Number.isFinite(tol) && tol >= 0) args.tolerance_pct = tol;
      if (toolName === 'export_results') {
        const lastRows = Array.isArray($janusAiLastToolResult?.rows) ? $janusAiLastToolResult.rows : [];
        args.format = exportFormat;
        args.filename = 'janus_ai_divergencias';
        args.rows = lastRows;
      }
      const res = await tauriService.janusAiExecuteTool(toolName, args, confirmed);
      janusAiLastToolResult.set(res);
      const failedCount = Number(res.failed_count ?? 0);
      const processedCount = Number(res.processed_count ?? (Array.isArray(res.rows) ? res.rows.length : 0));
      if (res.is_complete === false && !failedCount) {
        appendJanusAiLog('warn', `${toolName} retornou amostra parcial. Divida em lotes menores para análise completa.`);
      } else if (failedCount > 0) {
        appendJanusAiLog(
          'warn',
          `${toolName} concluída parcialmente: ${processedCount} processada(s), ${failedCount} com erro isolado.`
        );
      } else {
        appendJanusAiLog('success', `Ferramenta ${toolName} concluída.`);
      }
      void refreshAuditHistory();
      if (toolName !== 'export_results' && (sourcePath.trim() || qgisLayerName.trim()) && !mapPreview) {
        void loadMapPreview();
      }
      activeTab = 'analysis';
      analysisSubView = 'results';
      reactMascot('respond', 'response');
    } catch (e) {
      appendJanusAiLog('error', `${toolName}: ${String(e)}`);
      reactMascot('glitch', 'glitch');
    } finally {
      toolBusy = false;
    }
  }

  let resultRows = $derived(
    Array.isArray($janusAiLastToolResult?.rows)
      ? ($janusAiLastToolResult.rows as Record<string, unknown>[])
      : []
  );

  let resultColumns = $derived(
    resultRows.length > 0 && typeof resultRows[0] === 'object' && resultRows[0]
      ? Object.keys(resultRows[0])
      : []
  );

  let resultFeatureErrors = $derived(
    Array.isArray($janusAiLastToolResult?.feature_errors)
      ? ($janusAiLastToolResult.feature_errors as Record<string, unknown>[])
      : []
  );

  let resultIsPartial = $derived(
    Boolean($janusAiLastToolResult && $janusAiLastToolResult.is_complete === false)
  );

  let filteredResultRows = $derived.by(() => {
    const q = resultQuery.trim().toLowerCase();
    return resultRows.filter((row) => {
      if (onlyDivergent && 'divergent' in row && !row.divergent) return false;
      if (!q) return true;
      return Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  });

  let divergentIds = $derived.by(() => {
    const ids: string[] = [];
    for (const row of resultRows) {
      if (row.divergent === true || row.category || row.reason) {
        if (row.id) ids.push(String(row.id));
      }
      if (row.feature_a) ids.push(String(row.feature_a));
      if (row.feature_b) ids.push(String(row.feature_b));
    }
    return ids;
  });

  let messages = $derived($chatHistories[$prefs.city] ?? []);
  let sectorLabel = $derived(SECTORS.find((s) => s.id === $prefs.sector)?.label ?? '');
  let hasProjectData = $derived(
    Boolean($activeCity.items.length || $activeGuidance.parameters.length || $activeCity.documentText?.trim())
  );
  let localCommandDetected = $derived(intent(question));

  let filteredTools = $derived(
    selectedCategory === 'all'
      ? $janusAiTools
      : $janusAiTools.filter((t) => t.category === selectedCategory)
  );

  const GEO_PROMPTS = [
    'Verificar lotes sem tipo de imóvel',
    'Conferir quadras',
    'Verificar geometrias inválidas',
    'Conferir encaixe de vértices'
  ];

  async function scrollBottom() {
    await tick();
    if (transcriptEl) transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function clearConversation() {
    if ($aiBusy) return;
    Sound.play('clear');
    reactMascot('happy');
    runByMsgIndex = {};
    chatHistories.update((map) => ({ ...map, [$prefs.city]: [] }));
  }

  async function handleConfirm(confirmationId: string, approved: boolean) {
    try {
      await tauriService.janusAiConfirmAction(confirmationId, approved);
      appendJanusAiLog(
        approved ? 'success' : 'warn',
        approved ? `Ação ${confirmationId} aprovada.` : `Ação ${confirmationId} recusada.`
      );
    } catch (e) {
      appendJanusAiLog('error', String(e));
    }
  }

  async function handleSend(overrideText?: string) {
    if ($aiBusy) return;
    const rawText = (overrideText ?? question).trim();
    if (!rawText) return;

    const local = intent(rawText);
    if (local) {
      searchId = lookup(rawText);
      routine = local;
      revision++;
      question = '';
      activeTab = 'cadastro';
      return;
    }

    const cityId = $prefs.city;
    const prevList = $chatHistories[cityId] ?? [];

    // Integrated Ajuda fallback when no external AI key is configured (or explicit /ajuda command)
    if ($prefs.showAjuda && (!$connectedAgent || /^\/ajuda\b/i.test(rawText))) {
      const cleanQ = rawText.replace(/^\/ajuda\s*/i, '').trim() || rawText;
      question = '';
      aiBusy.set(true);
      setMascotActivity('thinking', 'send');
      chatHistories.update((map) => ({
        ...map,
        [cityId]: [...(map[cityId] ?? []), { role: 'user', text: rawText }]
      }));
      await scrollBottom();
      try {
        const { articles } = await loadActiveHelpArticles();
        const hit = answerHelpQuestion(articles, cleanQ);
        const reply =
          hit.found && hit.primary
            ? `### ${hit.primary.title}\n\n${hit.answerParagraphs.join('\n\n')}`
            : 'Não encontrei um exemplo direto na **Ajuda** com esses termos. Use `/cadastro` para rotinas do QGIS ou conecte um provedor de IA.';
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
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          const el = transcriptEl;
          const follow = el && el.scrollHeight - el.scrollTop - el.clientHeight < 85;
          partial = received;
          if (follow) void scrollBottom();
        });
    }
    const simple = /^(oi|olá|ola|bom dia|boa tarde|boa noite|teste|testando|obrigad[oa]|valeu)[.!?\s]*$/i.test(rawText);
    const reference =
      includeContext && !simple
        ? buildOperationalContext({
            city: $activeCity,
            projectDisplayName: projectLabel($activeCity.name),
            guidance: $activeGuidance,
            sector: $prefs.sector,
            question: rawText
          })
        : undefined;

    question = '';
    aiBusy.set(true);
    setMascotActivity('thinking', 'send');
    const analysisRequested = allowSummary && Boolean(sourcePath.trim() || qgisLayerName.trim());
    const useOrchestrator =
      tauriService.isNative &&
      $janusAiStatus.sidecar.running &&
      (analysisRequested || !quickChat || $connectedAgent.provider !== 'gemini');
    appendJanusAiLog(
      'info',
      useOrchestrator
        ? `Consultando orquestrador JanusAI (${$connectedAgent.provider} · ${$connectedAgent.model})…`
        : `Chat direto · ${$connectedAgent.provider} · ${$connectedAgent.model}.`
    );
    chatHistories.update((map) => ({
      ...map,
      [cityId]: [...(map[cityId] ?? []), { role: 'user', text: rawText }]
    }));
    await scrollBottom();

    try {
      if (useOrchestrator) {
        const context =
          allowSummary && (sourcePath.trim() || qgisLayerName.trim())
            ? { janus_local_analysis: true, source_path: sourcePath.trim(), layer_name: qgisLayerName.trim(), reference }
            : reference;
        allowSummary = false;
        const run = await tauriService.janusAiChat(rawText, prevList, context, $prefs.geminiModel);
        recordJanusAiRun(run);
        if (!run.ok) {
          throw Error(run.errors.join(' · ') || 'Falha na execução do agente.');
        }
        const nextIndex = prevList.length + 1;
        runByMsgIndex = { ...runByMsgIndex, [nextIndex]: run };
        chatHistories.update((map) => ({
          ...map,
          [cityId]: [...(map[cityId] ?? []), { role: 'assistant', text: run.answer }]
        }));
        appendJanusAiLog('success', `Execução ${run.runId} concluída via ${run.engine} em ${run.elapsedMs} ms.`);
        reactMascot('respond', 'response');
      } else {
        const answer = await sendAiMessage(
          rawText,
          simple ? [] : prevList,
          reference,
          $prefs.geminiModel,
          $connectedAgent.provider === 'gemini' ? onDelta : undefined,
          (notice) => {
            connectionNotice = notice;
            appendJanusAiLog('warn', notice);
          }
        );
        chatHistories.update((map) => ({
          ...map,
          [cityId]: [...(map[cityId] ?? []), { role: 'assistant', text: answer }]
        }));
        appendJanusAiLog(
          'success',
          `Resposta em ${Math.round(performance.now() - started)} ms${firstMs ? ' · 1º token em ' + firstMs + ' ms' : ''}.`
        );
        reactMascot('respond', 'response');
      }
    } catch (e) {
      const msg = String(e);
      chatHistories.update((map) => ({
        ...map,
        [cityId]: [...(map[cityId] ?? []), { role: 'error', text: msg }]
      }));
      appendJanusAiLog('error', msg);
      reactMascot('glitch', 'glitch');
    } finally {
      if (frame) cancelAnimationFrame(frame);
      partial = '';
      streamingCity = '';
      connectionNotice = '';
      aiBusy.set(false);
      setMascotActivity($chatOpen ? 'listening' : 'idle');
      await scrollBottom();
      document.getElementById('janus-ai-question')?.focus();
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  }

  function handleSavePluginConfig() {
    onSaveConfig({
      permissionProfile: draftProfile,
      pythonPath: draftPythonPath,
      qgisPath: draftQgisPath,
      timeoutSeconds: Number(draftTimeout) || 60,
      autoStartSidecar: $janusAiStatus.config.autoStartSidecar
    });
  }

  function profileLabel(profile: string) {
    if (profile === 'export_safe') return 'Exportação segura';
    if (profile === 'write_guarded') return 'Escrita assistida';
    return 'Somente leitura';
  }
</script>

<section id="janus-ai-hub" class={['janus-ai-hub', splitMode && 'is-split-enabled']} aria-label="Central JanusAI">
  <!-- Clean Top Bar -->
  <header class="hub-header">
    <div class="hub-header-left">
      <Button
        id="close-chat"
        variant="secondary"
        style="width:auto;padding:6px 11px;"
        aria-label={$radialShown ? 'Voltar ao menu circular' : 'Voltar ao painel'}
        onclick={() => void closeChat()}
      >
        {$radialShown ? '← Menu' : '← Painel'}
      </Button>
      <div class="hub-title-wrap">
        <strong>JanusAI</strong>
        <span>{projectLabel($activeCity.name) || 'Cadastro e geoprocessamento'}</span>
      </div>
    </div>

    <div class="hub-status-strip">
      <button
        type="button"
        class={['hub-pill', $janusAiQgisStatus?.bridgeConnected ? 'ok' : 'neutral']}
        title="Status da ponte QGIS"
        onclick={() => (activeTab = 'setup')}
      >
        <i aria-hidden="true"></i>
        <span>{$janusAiQgisStatus?.bridgeConnected ? 'QGIS ativo' : 'Ponte QGIS'}</span>
      </button>

      <button
        type="button"
        class={['hub-pill', $janusAiStatus.sidecar.running ? 'ok' : 'neutral']}
        title={$janusAiStatus.sidecar.statusMessage}
        onclick={handlePythonPillClick}
      >
        <i aria-hidden="true"></i>
        <span>
          {$janusAiStatus.sidecar.running
            ? 'GeoAgent ON'
            : $janusAiStatus.busy
              ? 'Preparando…'
              : 'Motor Python'}
        </span>
      </button>

      <button
        type="button"
        class={['hub-pill', $connectedAgent ? 'ok' : 'warn']}
        title="Configurar provedor e modelo LLM"
        onclick={() => openSettings('agent')}
      >
        <i aria-hidden="true"></i>
        <span>{$connectedAgent ? agentLabel($connectedAgent) : 'Conectar IA'}</span>
      </button>

      {#if !$radialShown}
        <button
          type="button"
          class={['hub-expand-btn', splitMode && 'split-on']}
          title="Alternar tela expandida"
          onclick={() => void toggleMaximize()}
        >
          Expandir
        </button>
      {/if}
    </div>
  </header>

  <!-- Non-intrusive Assisted Python Banner (only when user opens advanced geospatial tools or setup) -->
  {#if needPythonSetup && !dismissPythonBanner && (activeTab === 'analysis' || activeTab === 'setup')}
    <div class="python-setup-banner animate-fade-up">
      <div class="python-setup-copy">
        <strong>{$janusAiStatus.busy ? 'Preparando motor Python em segundo plano…' : 'Ativar motor geoespacial avançado (GeoAgent)?'}</strong>
        <small>
          As rotinas de <b>Cadastro QGIS</b> já funcionam sem instalar nada.
          {missingPython ? ' O WinGet instalará o Python 3.12 apenas no seu usuário.' : ''}
          Um ambiente isolado será configurado para mapas e auditorias SHP/GPKG.
        </small>
        {#if $janusAiStatus.message}
          <span class="setup-status-line" role="status">{$janusAiStatus.message}</span>
        {/if}
      </div>
      <div class="python-setup-actions">
        <Button
          variant="primary"
          style="width:auto;padding:6px 12px;"
          disabled={$janusAiStatus.busy}
          onclick={() => onSetupVenv(missingPython)}
        >
          Confirmar instalação
        </Button>
        <Button variant="ghost" style="width:auto;padding:6px 10px;" onclick={() => (dismissPythonBanner = true)}>
          Agora não
        </Button>
      </div>
    </div>
  {/if}

  <!-- Unified 4-Tab Segmented Bar -->
  <div class="hub-nav-row">
    <div class="hub-segmented-tabs" role="tablist" aria-label="Áreas do JanusAI">
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'cadastro'}
        class={['seg-tab', activeTab === 'cadastro' && 'active']}
        onclick={() => (activeTab = 'cadastro')}
      >
        <span>Cadastro QGIS</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'chat'}
        class={['seg-tab', activeTab === 'chat' && 'active']}
        onclick={() => (activeTab = 'chat')}
      >
        <span>Conversa</span>
        {#if messages.length > 0}
          <small>{messages.length}</small>
        {/if}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'analysis'}
        class={['seg-tab', activeTab === 'analysis' && 'active']}
        onclick={() => (activeTab = 'analysis')}
      >
        <span>Análise & Mapa</span>
        {#if resultRows.length > 0}
          <small>{resultRows.length}</small>
        {/if}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'setup'}
        class={['seg-tab', activeTab === 'setup' && 'active']}
        onclick={() => (activeTab = 'setup')}
      >
        <span>Ambiente</span>
      </button>
    </div>

    <button
      type="button"
      class={['split-toggle-desktop', splitMode && 'active']}
      title="Exibir conversa lado a lado em telas largas"
      onclick={() => (splitMode = !splitMode)}
    >
      {splitMode ? 'Lado a lado: ON' : 'Tela única'}
    </button>
  </div>

  <!-- Main Responsive Body -->
  <div class="hub-body">
    <!-- Left / Primary Chat Column -->
    <div
      class={[
        'hub-pane hub-pane-chat',
        activeTab === 'chat' && 'is-active-tab',
        splitMode && activeTab !== 'chat' && 'desktop-split-chat'
      ]}
    >
      <div class="pane-subheader">
        <div>
          <strong>Conversa inteligente</strong>
          <small>
            {#if hasProjectData && includeContext}
              Contexto: {projectLabel($activeCity.name)} · {$activeCity.items.length} divergência(s){sectorLabel ? ` · ${sectorLabel}` : ''}
            {:else}
              Comandos locais /cadastro, dúvidas na Ajuda ou consulta ao modelo IA
            {/if}
          </small>
        </div>
        <Button
          variant="ghost"
          style="width:auto;padding:5px 9px;font-size:10.5px;"
          disabled={$aiBusy || !messages.length}
          onclick={clearConversation}
        >
          Limpar
        </Button>
      </div>

      <div bind:this={transcriptEl} class="hub-transcript" role="log" aria-label="Conversa JanusAI" aria-live="polite">
        {#if !messages.length}
          <div class="hub-empty-chat">
            <h3>Como posso ajudar no seu cadastro hoje?</h3>
            <p class="small">
              Dispare rotinas diretas no QGIS, tire dúvidas operacionais ou peça análises geoespaciais.
            </p>
            <div class="hub-prompts-grid">
              {#each GEO_PROMPTS as prompt (prompt)}
                <button type="button" class="hub-prompt-chip" onclick={() => void handleSend(prompt)}>
                  <span>⚡</span>
                  <span>{prompt}</span>
                </button>
              {/each}
            </div>
            {#if !$connectedAgent}
              <div style="margin-top:12px;">
                <Button variant="secondary" style="width:auto;" onclick={() => openSettings('agent')}>
                  Conectar provedor IA (opcional)
                </Button>
              </div>
            {/if}
          </div>
        {/if}

        {#each messages as msg, i (i)}
          <div class={`chat-message chat-message-${msg.role} animate-fade-up`}>
            <span class="chat-author">
              {msg.role === 'user' ? 'Você' : msg.role === 'error' ? 'Aviso' : 'JanusAI'}
              {#if runByMsgIndex[i]}
                · {runByMsgIndex[i].engine === 'geoagent-strands' ? 'GeoAgent' : 'LLM direto'} ({runByMsgIndex[i].elapsedMs} ms)
              {/if}
            </span>
            {#if runByMsgIndex[i]}
              <div class="run-meta-box">
                <small><strong>Plano:</strong> {runByMsgIndex[i].interpretation}</small>
                {#if runByMsgIndex[i].plannedTools.length > 0}
                  <div class="run-tools-row">
                    {#each runByMsgIndex[i].plannedTools as t (t)}
                      <code>{t}</code>
                    {/each}
                  </div>
                {/if}
                {#if runByMsgIndex[i].warnings.length > 0}
                  <small class="run-warn">{runByMsgIndex[i].warnings.join(' ')}</small>
                {/if}
              </div>
            {/if}
            {#if msg.role === 'assistant'}
              <ChatAnswer text={msg.text} />
            {:else}
              <p>{msg.text}</p>
            {/if}
          </div>
        {/each}

        {#if partial && streamingCity === $prefs.city}
          <div class="chat-message chat-message-assistant" aria-busy="true">
            <span class="chat-author">JanusAI · respondendo…</span>
            <ChatAnswer text={partial} />
          </div>
        {:else if $aiBusy}
          {#if connectionNotice && streamingCity === $prefs.city}
            <div role="status" class="small">{connectionNotice}</div>
          {/if}
          <Loading label="JanusAI está processando sua solicitação" />
        {/if}
      </div>

      <!-- Clean Pill-Based Composer -->
      <div class="chat-compose modern-compose">
        {#if localCommandDetected}
          <div class="local-cmd-badge" role="status">
            ⚡ Rotina local detectada — abre direto no Cadastro QGIS sem enviar dados à IA
          </div>
        {/if}

        <textarea
          id="janus-ai-question"
          rows="2"
          maxlength="10000"
          placeholder="Pergunte algo ou digite: localizar lote 000123 / conferir quadras…"
          bind:value={question}
          onkeydown={handleKeydown}
        ></textarea>

        <div class="compose-bottom-bar">
          <div class="compose-pills">
            <button
              type="button"
              class={['compose-opt-pill', includeContext && 'active']}
              title="Incluir divergências e parâmetros do projeto ativo"
              onclick={() => (includeContext = !includeContext)}
            >
              {includeContext ? '✓ ' : ''}Projeto ativo
            </button>

            {#if $connectedAgent?.provider === 'gemini' && $janusAiStatus.sidecar.running}
              <button
                type="button"
                class={['compose-opt-pill', !quickChat && 'active']}
                title="Alternar entre resposta rápida Gemini e orquestrador GeoAgent"
                onclick={() => (quickChat = !quickChat)}
              >
                {quickChat ? 'Modo: Rápido' : 'Modo: GeoAgent'}
              </button>
            {/if}

            {#if $janusAiStatus.sidecar.running && (sourcePath.trim() || qgisLayerName.trim())}
              <button
                type="button"
                class={['compose-opt-pill', allowSummary && 'active']}
                title="Permitir envio de totais agregados da camada nesta pergunta"
                onclick={() => (allowSummary = !allowSummary)}
              >
                {allowSummary ? '✓ ' : ''}Totais da camada
              </button>
            {/if}
          </div>

          <Button
            id="ask-ai"
            variant="primary"
            style="width:auto;padding:7px 14px;"
            disabled={(!$connectedAgent && !localCommandDetected && !$prefs.showAjuda) || $aiBusy}
            onclick={() => void handleSend()}
          >
            {localCommandDetected ? 'Abrir rotina →' : 'Enviar ↑'}
          </Button>
        </div>
      </div>
    </div>

    <!-- Right / Workbench Column -->
    <div
      class={[
        'hub-pane hub-pane-work',
        activeTab !== 'chat' && 'is-active-tab',
        splitMode && activeTab === 'chat' && 'desktop-split-work'
      ]}
    >
      <div class="hub-scroll-pane side-scroll">
        <!-- TAB 1: CADASTRO QGIS (kept mounted via hidden so active report state survives tab switches!) -->
        <div hidden={activeTab !== 'cadastro' && !(splitMode && activeTab === 'chat')}>
          {#key $activeCity.id + ':' + revision}
            <Cadastro
              city={$activeCity.id}
              initial={routine}
              {searchId}
              prepare={prepareTotals}
              onOpenBridgeSetup={() => (activeTab = 'setup')}
            />
          {/key}
        </div>

        <!-- TAB 3: ANÁLISE & MAPA (Unified Tools + Map Preview + Divergence Table) -->
        {#if activeTab === 'analysis'}
          <Card
            title="Fonte vetorial e planilha"
            badge={$janusAiQgisStatus?.bridgeConnected ? 'QGIS / Local' : 'Arquivo local'}
          >
            <div class="source-grid">
              <label class="compact-field">
                <span>Arquivo vetorial (.geojson, .gpkg, .shp)</span>
                <input
                  id="geo-source-path"
                  maxlength="500"
                  placeholder="Ex.: C:\Projetos\lotes.geojson"
                  bind:value={sourcePath}
                />
              </label>
              <label class="compact-field">
                <span>Camada do QGIS conectado (opcional)</span>
                <input
                  id="geo-layer-name"
                  maxlength="160"
                  placeholder="Ex.: lotes_urbanos"
                  bind:value={qgisLayerName}
                />
              </label>
            </div>

            <div class="source-grid two-thirds" style="margin-top:6px;">
              <label class="compact-field">
                <span>Planilha cadastral (.csv, opcional)</span>
                <input
                  id="geo-table-path"
                  maxlength="500"
                  placeholder="Ex.: C:\Projetos\cadastro.csv"
                  bind:value={tablePath}
                />
              </label>
              <label class="compact-field">
                <span>Tolerância de área (%)</span>
                <input id="geo-tolerance" type="number" min="0" max="100" step="0.5" bind:value={tolerancePct} />
              </label>
            </div>

            <div class="row-actions" style="margin-top:8px;">
              <Button
                variant="primary"
                style="width:auto;"
                disabled={toolBusy || !$janusAiStatus.sidecar.running}
                onclick={() => void executeTool('build_divergence_table', false)}
              >
                Auditar divergências
              </Button>
              <Button
                variant="secondary"
                style="width:auto;"
                disabled={toolBusy || !$janusAiStatus.sidecar.running}
                onclick={() => void loadMapPreview()}
              >
                Visualizar mapa
              </Button>
              {#if !$janusAiStatus.sidecar.running}
                <Button
                  variant="ghost"
                  style="width:auto;"
                  disabled={$janusAiStatus.busy}
                  onclick={handlePythonPillClick}
                >
                  Iniciar Python →
                </Button>
              {/if}
            </div>
          </Card>

          <div class="subview-switch">
            <button
              type="button"
              class={[analysisSubView === 'tools' && 'active']}
              onclick={() => (analysisSubView = 'tools')}
            >
              Catálogo de Ferramentas ({$janusAiTools.length})
            </button>
            <button
              type="button"
              class={[analysisSubView === 'results' && 'active']}
              onclick={() => (analysisSubView = 'results')}
            >
              Mapa e Resultados {resultRows.length ? `(${resultRows.length})` : ''}
            </button>
          </div>

          {#if analysisSubView === 'tools'}
            <div class="category-chips" aria-label="Categorias de ferramentas">
              <button
                type="button"
                class={['cat-chip', selectedCategory === 'all' && 'active']}
                onclick={() => (selectedCategory = 'all')}
              >
                Todas ({$janusAiTools.length})
              </button>
              {#each TOOL_CATEGORIES as cat (cat.id)}
                <button
                  type="button"
                  class={['cat-chip', selectedCategory === cat.id && 'active']}
                  title={cat.description}
                  onclick={() => (selectedCategory = cat.id)}
                >
                  {cat.label}
                </button>
              {/each}
            </div>

            {#if !$janusAiStatus.sidecar.running}
              <Card
                title="Motor Python parado"
                description="Inicie o serviço Python isolado para habilitar as 9 ferramentas geoespaciais de SHP, GPKG e GeoJSON."
              >
                <Button
                  variant="primary"
                  style="width:auto;"
                  disabled={$janusAiStatus.busy}
                  onclick={() => onServiceAction('start')}
                >
                  Iniciar motor Python
                </Button>
              </Card>
            {:else if filteredTools.length === 0}
              <p class="small">Nenhuma ferramenta nesta categoria.</p>
            {:else}
              <div class="tools-grid">
                {#each filteredTools as tool (tool.name)}
                  <article class="tool-card">
                    <div class="tool-card-top">
                      <strong>{tool.title}</strong>
                      <span class={['tool-badge', tool.requires_confirmation ? 'confirm' : 'readonly']}>
                        {tool.requires_confirmation ? 'Confirmação' : 'Leitura segura'}
                      </span>
                    </div>
                    <p class="small" style="margin:4px 0 8px;">{tool.description}</p>
                    <div class="tool-card-meta">
                      <code>{tool.name}</code>
                      {#if tool.implemented}
                        <Button
                          variant="secondary"
                          style="width:auto;padding:4px 10px;font-size:10.5px;"
                          disabled={toolBusy}
                          onclick={() => void executeTool(tool.name, false)}
                        >
                          Executar
                        </Button>
                      {:else}
                        <span class="tool-status-tag">Prevista</span>
                      {/if}
                    </div>
                  </article>
                {/each}
              </div>
            {/if}
          {:else}
            {#if mapPreview}
              <GeoMapPreview
                preview={mapPreview}
                highlightedIds={divergentIds}
                selectedId={selectedFeatureId}
                onSelectFeature={(f) => (selectedFeatureId = f.id)}
              />
            {/if}

            {#if !$janusAiLastToolResult}
              <Card
                title="Nenhum resultado ainda"
                description="Escolha uma fonte de dados acima e clique em 'Auditar divergências' ou execute uma ferramenta do catálogo."
              />
            {:else}
              <Card title={`Resultado · ${String($janusAiLastToolResult.tool || 'auditoria')}`}>
                {#if resultIsPartial}
                  <div class="confirm-box" style="margin-bottom:8px;">
                    <p class="small" style="margin:0;">
                      <strong>Auditoria parcial:</strong>
                      {String($janusAiLastToolResult.processed_count ?? resultRows.length)} feições avaliadas e
                      <strong>{resultFeatureErrors.length}</strong> com erro geométrico isolado (sem alterar o arquivo original).
                    </p>
                  </div>
                {:else if $janusAiLastToolResult.is_complete === true}
                  <p class="small" style="margin:0 0 6px;color:var(--success);font-weight:600;">
                    ✓ Auditoria completa ({String($janusAiLastToolResult.total_features ?? resultRows.length)} feições).
                  </p>
                {/if}

                <div class="results-toolbar">
                  <input
                    type="search"
                    placeholder="Filtrar registros…"
                    aria-label="Filtrar resultados"
                    bind:value={resultQuery}
                  />
                  <label class="chat-context" style="margin:0;white-space:nowrap;">
                    <input type="checkbox" bind:checked={onlyDivergent} />
                    Só divergências
                  </label>
                </div>

                {#if resultRows.length > 0}
                  <div class="results-export-bar">
                    <span class="small" style="margin:0;">
                      {filteredResultRows.length} de {resultRows.length} registro(s)
                    </span>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <select
                        aria-label="Formato de exportação"
                        bind:value={exportFormat}
                        style="width:auto;padding:4px 8px;font-size:10.5px;"
                      >
                        <option value="csv">CSV (.csv)</option>
                        <option value="md">Relatório (.md)</option>
                        <option value="geojson">GeoJSON (.geojson)</option>
                        <option value="json">JSON (.json)</option>
                        <option value="gpkg">GeoPackage (.gpkg)</option>
                      </select>
                      <Button
                        variant="secondary"
                        style="width:auto;padding:5px 10px;font-size:10.5px;"
                        disabled={toolBusy}
                        onclick={() => void executeTool('export_results', false)}
                      >
                        Exportar
                      </Button>
                    </div>
                  </div>
                {/if}

                {#if pendingExportConfirm}
                  <div class="confirm-box" style="margin-bottom:8px;">
                    <p class="small" style="margin:0 0 6px;">
                      <strong>Confirmar exportação ({exportFormat.toUpperCase()}):</strong> grava uma cópia nova em
                      <code>dados/plugins/janus-ai/exports/</code> preservando seus arquivos originais.
                    </p>
                    <div style="display:flex;gap:6px;">
                      <Button
                        variant="primary"
                        style="width:auto;padding:5px 10px;"
                        onclick={() => void executeTool('export_results', true)}
                      >
                        Confirmar
                      </Button>
                      <Button
                        variant="ghost"
                        style="width:auto;padding:5px 10px;"
                        onclick={() => (pendingExportConfirm = false)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                {/if}

                {#if filteredResultRows.length > 0 && resultColumns.length > 0}
                  <div class="results-table-wrap">
                    <table class="results-table">
                      <thead>
                        <tr>
                          {#each resultColumns as col (col)}
                            <th>{col}</th>
                          {/each}
                        </tr>
                      </thead>
                      <tbody>
                        {#each filteredResultRows.slice(0, 100) as row, ri (ri)}
                          <tr
                            class={[
                              String(row.id ?? row.feature_a ?? '') &&
                                String(row.id ?? row.feature_a ?? '') === selectedFeatureId &&
                                'selected-row'
                            ]}
                            onclick={() => {
                              const rId = String(row.id ?? row.feature_a ?? '');
                              if (rId) selectedFeatureId = rId;
                            }}
                          >
                            {#each resultColumns as col (col)}
                              <td>{row[col] ?? '—'}</td>
                            {/each}
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                {:else}
                  <pre class="results-json">{JSON.stringify($janusAiLastToolResult, null, 2)}</pre>
                {/if}
              </Card>
            {/if}
          {/if}

        <!-- TAB 4: AMBIENTE & PONTE QGIS (Clean visual cards + Progressive Disclosure) -->
        {:else if activeTab === 'setup'}
          <Card
            title="Ponte com o QGIS Desktop"
            badge={bridgeStateLabel($janusAiQgisStatus?.bridgeState)}
            description="Necessária para as rotinas instantâneas da aba Cadastro QGIS."
          >
            <dl class="meta-list">
              <div>
                <dt>QGIS detectado</dt>
                <dd>
                  {$janusAiQgisStatus?.installed ? $janusAiQgisStatus.version : 'Não detectado'}
                </dd>
              </div>
              <div>
                <dt>Complemento Janus QGIS Bridge</dt>
                <dd>
                  {$janusAiQgisStatus?.bridgeInstalled ? 'Instalado no perfil' : 'Não instalado'}
                </dd>
              </div>
              {#if $janusAiQgisStatus?.bridgeConnected}
                <div>
                  <dt>Projeto aberto</dt>
                  <dd>
                    {$janusAiQgisStatus.projectTitle || $janusAiQgisStatus.projectPath || 'Projeto ativo'} ({$janusAiQgisStatus.layerCount} camadas)
                  </dd>
                </div>
              {/if}
            </dl>

            {#if $janusAiQgisStatus && $janusAiQgisStatus.profiles.length > 1}
              <label class="field-label" for="qgis-profile-select">PERFIL DO QGIS</label>
              <select
                id="qgis-profile-select"
                bind:value={selectedQgisProfile}
                onchange={() => void refreshQgisStatus(true, selectedQgisProfile)}
              >
                {#each $janusAiQgisStatus.profiles as prof (prof.name)}
                  <option value={prof.name}>
                    {prof.name}{prof.isActive ? ' (ativo)' : ''}{prof.pluginInstalled ? ' · ponte instalada' : ''}
                  </option>
                {/each}
              </select>
            {/if}

            <div class="row-actions" style="margin-top:8px;">
              {#if !$janusAiQgisStatus?.bridgeInstalled || !$janusAiQgisStatus.discovery.ok}
                <Button variant="primary" style="width:auto;" disabled={qgisBusy} onclick={() => void installQgisBridge()}>
                  Instalar ponte no QGIS
                </Button>
              {:else}
                <Button variant="secondary" style="width:auto;" disabled={qgisBusy} onclick={() => void installQgisBridge()}>
                  Atualizar ponte no QGIS
                </Button>
              {/if}
              <Button variant="ghost" style="width:auto;" disabled={qgisBusy} onclick={() => void refreshQgisStatus(true)}>
                Verificar conexão
              </Button>
            </div>
          </Card>

          <Card
            title="Motor Python GeoAgent"
            badge={$janusAiStatus.sidecar.running ? 'Em execução' : 'Parado'}
            description="Opcional para o Cadastro QGIS. Usado nas 9 ferramentas geoespaciais avançadas e mapas locais."
          >
            <dl class="meta-list">
              <div>
                <dt>Python detectado</dt>
                <dd>
                  {$janusAiStatus.environment.pythonDetected
                    ? `${$janusAiStatus.environment.pythonVersion} ${$janusAiStatus.environment.pythonCompatible ? '✓' : '(recomenda-se 3.12)'}`
                    : 'Não detectado'}
                </dd>
              </div>
              <div>
                <dt>Ambiente isolado (venv)</dt>
                <dd>{$janusAiStatus.environment.venvReady ? 'Pronto' : 'Não preparado'}</dd>
              </div>
            </dl>

            {#if $janusAiStatus.environment.pythonWarning}
              <div class="confirm-box" style="margin-top:8px;">
                <p class="small" style="margin:0 0 6px;">{$janusAiStatus.environment.pythonWarning}</p>
                {#if $janusAiStatus.environment.python312Detected}
                  <Button
                    variant="secondary"
                    style="width:auto;padding:4px 9px;font-size:10px;"
                    onclick={() => {
                      draftPythonPath = $janusAiStatus.environment.python312Path;
                      appendJanusAiLog('info', `Python 3.12 selecionado (${draftPythonPath}). Salve abaixo.`);
                    }}
                  >
                    Usar Python 3.12 detectado
                  </Button>
                {/if}
              </div>
            {/if}

            <div class="row-actions" style="margin-top:8px;">
              {#if !$janusAiStatus.sidecar.running}
                <Button
                  variant="primary"
                  style="width:auto;"
                  disabled={$janusAiStatus.busy}
                  onclick={() => onServiceAction('start')}
                >
                  Iniciar motor Python
                </Button>
              {:else}
                <Button
                  variant="secondary"
                  style="width:auto;"
                  disabled={$janusAiStatus.busy}
                  onclick={() => onServiceAction('ping')}
                >
                  Verificar saúde
                </Button>
                <Button
                  variant="ghost"
                  style="width:auto;"
                  disabled={$janusAiStatus.busy}
                  onclick={() => onServiceAction('stop')}
                >
                  Parar motor
                </Button>
              {/if}
              <Button
                variant="secondary"
                style="width:auto;"
                disabled={$janusAiStatus.busy}
                onclick={() => onSetupVenv(missingPython)}
              >
                Preparar / reparar venv
              </Button>
            </div>
          </Card>

          {#if $janusAiLastRun && $janusAiLastRun.pendingConfirmations.length > 0}
            <Card title="Confirmações pendentes">
              {#each $janusAiLastRun.pendingConfirmations as conf (conf.confirmationId)}
                <div class="confirm-box">
                  <p class="small" style="margin:0 0 6px;">
                    <strong>{conf.toolName}:</strong> {conf.description}
                  </p>
                  <div style="display:flex;gap:6px;">
                    <Button variant="primary" style="width:auto;padding:5px 10px;" onclick={() => void handleConfirm(conf.confirmationId, true)}>
                      Aprovar
                    </Button>
                    <Button variant="ghost" style="width:auto;padding:5px 10px;" onclick={() => void handleConfirm(conf.confirmationId, false)}>
                      Recusar
                    </Button>
                  </div>
                </div>
              {/each}
            </Card>
          {/if}

          <!-- Progressive Disclosure Drawers for Advanced Settings & Technical Diagnostics -->
          <details class="tech-drawer">
            <summary>Permissões e caminhos avançados ({profileLabel(draftProfile)})</summary>
            <div class="tech-drawer-body">
              <label class="field-label" style="margin-top:0;" for="janus-ai-profile">PERFIL DE PERMISSÃO</label>
              <select id="janus-ai-profile" bind:value={draftProfile}>
                <option value="read_only">Somente leitura (padrão seguro)</option>
                <option value="export_safe">Exportação segura (com confirmação)</option>
                <option value="write_guarded">Escrita assistida (com prévia e confirmação)</option>
              </select>

              <label class="field-label" for="janus-ai-python">EXECUTÁVEL PYTHON (OPCIONAL)</label>
              <input
                id="janus-ai-python"
                maxlength="500"
                placeholder="Automático (venv isolado)"
                bind:value={draftPythonPath}
              />

              <label class="field-label" for="janus-ai-qgis">PASTA DO QGIS (OPCIONAL)</label>
              <input
                id="janus-ai-qgis"
                maxlength="500"
                placeholder="Detecção automática"
                bind:value={draftQgisPath}
              />

              <label class="field-label" for="janus-ai-timeout">LIMITE POR OPERAÇÃO (SEGUNDOS)</label>
              <input id="janus-ai-timeout" type="number" min="10" max="300" bind:value={draftTimeout} />

              <div style="margin-top:8px;">
                <Button variant="primary" style="width:auto;" disabled={$janusAiStatus.busy} onclick={handleSavePluginConfig}>
                  Salvar configurações
                </Button>
              </div>
            </div>
          </details>

          <details class="tech-drawer">
            <summary>Diagnóstico de bibliotecas e logs ({$janusAiLogs.length} eventos)</summary>
            <div class="tech-drawer-body">
              <dl class="meta-list">
                <div><dt>GeoAgent</dt><dd>{libDiagLabel('geoagent')}</dd></div>
                <div><dt>GeoPandas</dt><dd>{libDiagLabel('geopandas')}</dd></div>
                <div><dt>Shapely / GEOS</dt><dd>{libDiagLabel('shapely')}</dd></div>
                <div><dt>PyOGRIO / GDAL</dt><dd>{libDiagLabel('pyogrio')}</dd></div>
                <div><dt>PyProj</dt><dd>{libDiagLabel('pyproj')}</dd></div>
                <div><dt>NumPy</dt><dd>{libDiagLabel('numpy')}</dd></div>
                <div><dt>Histórico de sessão</dt><dd>{$janusAiRunHistory.length} execução(ões)</dd></div>
              </dl>

              <div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 6px;">
                <strong style="font-size:11px;">Eventos desta sessão</strong>
                <div style="display:flex;gap:6px;">
                  <Button
                    variant="ghost"
                    style="width:auto;padding:3px 8px;font-size:10px;"
                    disabled={!$janusAiStatus.sidecar.running}
                    onclick={() => void refreshAuditHistory()}
                  >
                    Ler operations.jsonl
                  </Button>
                  <Button
                    variant="ghost"
                    style="width:auto;padding:3px 8px;font-size:10px;"
                    disabled={!$janusAiLogs.length}
                    onclick={clearJanusAiLogs}
                  >
                    Limpar
                  </Button>
                </div>
              </div>

              {#if $janusAiLogs.length > 0}
                <ul class="log-list">
                  {#each $janusAiLogs as entry (entry.id)}
                    <li class={`log-item log-${entry.level}`}>
                      <time>{entry.timestamp}</time>
                      <span>{entry.message}</span>
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="small" style="margin:0;">Nenhum evento registrado nesta sessão.</p>
              {/if}

              {#if auditEntries.length > 0}
                <strong style="display:block;font-size:11px;margin:10px 0 6px;">Auditoria persistente</strong>
                <ul class="log-list">
                  {#each auditEntries as item, ai (ai)}
                    <li class={`log-item ${item.ok ? 'log-success' : 'log-error'}`}>
                      <time>{item.timestamp.slice(11, 19)}</time>
                      <span><strong>{item.name}</strong> · {item.summary}</span>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          </details>
        {/if}
      </div>
    </div>
  </div>

  <footer class="hub-footer">
    <span>JanusAI · Cadastro QGIS & Agentes Geoespaciais</span>
    <span>Janus {APP_VERSION}</span>
  </footer>
</section>

<style>
  .janus-ai-hub {
    display: flex;
    flex: 1;
    min-height: 0;
    flex-direction: column;
    padding: 8px 14px 10px;
    gap: 8px;
  }

  .hub-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .hub-header-left {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .hub-title-wrap {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .hub-title-wrap strong {
    font-size: 14.5px;
    color: var(--ink-primary);
    line-height: 1.2;
  }

  .hub-title-wrap span {
    font-size: 10px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hub-status-strip {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .hub-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    font-size: 10px;
    font-weight: 650;
    transition: border-color 0.16s ease;
  }

  .hub-pill:hover {
    border-color: var(--accent);
  }

  .hub-pill i {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: var(--ink-muted);
  }

  .hub-pill.ok i {
    background: var(--success);
  }

  .hub-pill.warn i {
    background: var(--danger);
  }

  .hub-expand-btn {
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-control);
    color: var(--accent);
    font-size: 10px;
    font-weight: 700;
  }

  .python-setup-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-accent);
    flex-shrink: 0;
  }

  .python-setup-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1 1 240px;
  }

  .python-setup-copy strong {
    font-size: 11.5px;
  }

  .python-setup-copy small {
    font-size: 10.5px;
    color: var(--ink-secondary);
    line-height: 1.45;
  }

  .setup-status-line {
    font-size: 10px;
    font-weight: 650;
    color: var(--accent);
    margin-top: 2px;
  }

  .python-setup-actions {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  /* Unified Segmented Navigation */
  .hub-nav-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .hub-segmented-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    padding: 3px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border-subtle);
    flex: 1;
  }

  .seg-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 7px 6px;
    border-radius: var(--radius-sm);
    font-size: 11px;
    font-weight: 650;
    color: var(--ink-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
  }

  .seg-tab small {
    font-size: 9.5px;
    padding: 1px 5px;
    border-radius: var(--radius-pill);
    background: rgba(60, 98, 124, 0.14);
    color: var(--accent);
  }

  .seg-tab.active {
    background: var(--surface-card-strong);
    color: var(--accent);
    box-shadow: 0 1px 4px rgba(10, 22, 32, 0.08);
  }

  .split-toggle-desktop {
    display: none;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 10.5px;
    font-weight: 650;
    white-space: nowrap;
  }

  .split-toggle-desktop.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .hub-body {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: 14px;
  }

  .hub-pane {
    display: none;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    flex: 1;
    gap: 8px;
  }

  .hub-pane.is-active-tab {
    display: flex;
  }

  @media (min-width: 920px) {
    .split-toggle-desktop {
      display: inline-flex;
    }

    .janus-ai-hub.is-split-enabled .hub-pane.desktop-split-chat {
      display: flex;
      flex: 0.95;
      border-right: 1px solid var(--border-subtle);
      padding-right: 12px;
    }

    .janus-ai-hub.is-split-enabled .hub-pane.desktop-split-work {
      display: flex;
      flex: 1.05;
    }

    .janus-ai-hub.is-split-enabled .hub-pane-chat.is-active-tab {
      border-right: 1px solid var(--border-subtle);
      padding-right: 12px;
      flex: 0.95;
    }
  }

  .pane-subheader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .pane-subheader strong {
    display: block;
    font-size: 12px;
    color: var(--ink-primary);
  }

  .pane-subheader small {
    display: block;
    font-size: 10px;
    color: var(--ink-muted);
  }

  .hub-transcript {
    flex: 1;
    min-height: 120px;
    overflow-y: auto;
    padding: 4px 2px;
  }

  .hub-empty-chat {
    padding: 18px 8px;
    text-align: center;
  }

  .hub-empty-chat h3 {
    margin: 0 0 6px;
    font-size: 15px;
    color: var(--ink-primary);
  }

  .hub-prompts-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 6px;
    margin-top: 12px;
  }

  .hub-prompt-chip {
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-card);
    border: 1px solid var(--border-control);
    color: var(--accent);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.35;
    transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
  }

  .hub-prompt-chip:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
    transform: translateY(-1px);
  }

  .modern-compose {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
  }

  .local-cmd-badge {
    font-size: 10px;
    font-weight: 700;
    color: var(--success);
    background: rgba(60, 110, 89, 0.13);
    padding: 4px 8px;
    border-radius: var(--radius-xs);
  }

  .compose-bottom-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .compose-pills {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .compose-opt-pill {
    font-size: 10px;
    font-weight: 650;
    padding: 4px 9px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-muted);
    transition: all 0.15s ease;
  }

  .compose-opt-pill.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .hub-scroll-pane {
    overflow-x: hidden;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-right: 3px;
  }

  .source-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 8px;
  }

  .source-grid.two-thirds {
    grid-template-columns: 1.6fr 0.8fr;
  }

  .compact-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .compact-field span {
    font-size: 10px;
    font-weight: 650;
    color: var(--ink-secondary);
  }

  .row-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
  }

  .subview-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 3px;
    border-radius: var(--radius-sm);
    background: var(--surface-muted);
  }

  .subview-switch button {
    padding: 6px 10px;
    border-radius: var(--radius-xs);
    font-size: 11px;
    font-weight: 650;
    color: var(--ink-secondary);
  }

  .subview-switch button.active {
    background: var(--surface-card-strong);
    color: var(--accent);
    box-shadow: 0 1px 3px rgba(10, 22, 32, 0.08);
  }

  .category-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .cat-chip {
    padding: 4px 9px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 10px;
    font-weight: 600;
  }

  .cat-chip.active {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  .tools-grid {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .tool-card {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card-strong);
  }

  .tool-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }

  .tool-card-top strong {
    font-size: 11.5px;
    color: var(--ink-primary);
  }

  .tool-badge {
    font-size: 9px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
  }

  .tool-badge.readonly {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .tool-badge.confirm {
    background: var(--danger-bg);
    color: var(--danger);
  }

  .tool-card-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 9.5px;
    color: var(--ink-muted);
  }

  .tool-status-tag {
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    background: var(--surface-muted);
    color: var(--ink-secondary);
  }

  .tech-drawer {
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card);
    padding: 10px 12px;
  }

  .tech-drawer summary {
    cursor: pointer;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--accent);
  }

  .tech-drawer-body {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--border-subtle);
  }

  .meta-list {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .meta-list > div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 10.5px;
    border-bottom: 1px solid var(--border-subtle);
    padding-bottom: 4px;
  }

  .meta-list > div:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }

  .meta-list dt {
    color: var(--ink-muted);
  }

  .meta-list dd {
    margin: 0;
    color: var(--ink-primary);
    font-weight: 600;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .log-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 210px;
    overflow-y: auto;
  }

  .log-item {
    display: flex;
    gap: 7px;
    font-size: 10px;
    line-height: 1.45;
    padding: 5px 7px;
    border-radius: var(--radius-xs);
    background: var(--surface-card-strong);
    border-left: 3px solid var(--border-control);
  }

  .log-item time {
    color: var(--ink-muted);
    flex-shrink: 0;
  }

  .log-success {
    border-left-color: var(--success);
  }

  .log-warn {
    border-left-color: var(--accent);
  }

  .log-error {
    border-left-color: var(--danger);
    background: var(--danger-bg);
  }

  .run-meta-box {
    margin: 0 0 6px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    background: var(--surface-card);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 10px;
    color: var(--ink-secondary);
  }

  .run-tools-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .run-tools-row code {
    font-size: 9.5px;
    padding: 1px 5px;
    border-radius: var(--radius-xs);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .run-warn {
    color: var(--danger);
  }

  .confirm-box {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--danger);
    background: var(--danger-bg);
  }

  .results-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
  }

  .results-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10px;
  }

  .results-table th,
  .results-table td {
    padding: 5px 7px;
    border-bottom: 1px solid var(--border-subtle);
    text-align: left;
    white-space: nowrap;
  }

  .results-table th {
    background: var(--surface-header);
    color: var(--accent);
    font-weight: 650;
  }

  .results-toolbar {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }

  .results-toolbar input[type='search'] {
    flex: 1 1 140px;
    padding: 5px 8px;
    font-size: 10.5px;
  }

  .results-export-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }

  .results-table tbody tr {
    cursor: pointer;
  }

  .results-table tbody tr.selected-row {
    background: var(--accent-soft);
  }

  .results-json {
    margin: 0;
    padding: 8px;
    border-radius: var(--radius-sm);
    background: var(--surface-input);
    font-size: 10px;
    overflow-x: auto;
    max-height: 260px;
  }

  .hub-footer {
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: var(--ink-muted);
    border-top: 1px solid var(--border-subtle);
    padding-top: 6px;
    flex-shrink: 0;
  }
</style>
