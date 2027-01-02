<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { City } from '../../app/config';
  import { tauriService } from '../../services/tauri';
  import { logEvent } from '../../services/logger';
  import { copyOrPasteText, maximized, notify, prefs, reactMascot } from '../../app/state';
  import { dockWindow, setCompact, showPage } from '../../app/navigation';
  import { capture, visionBusy, type Box } from './screen';
  import { labels, names, numberBR, preview, validSelection, validTemplate } from './logic.mjs';
  import {
    activateVision,
    applyCalibrationCrops,
    clearVisionSetup,
    deactivateVision,
    ensureVisionSetupLoaded,
    loadCityVisionTemplates,
    refreshVisionWindows,
    saveCityVisionTemplates,
    setManualVisionValue,
    setVisionWindowTarget,
    switchToAutoGeosystemMode,
    visionActive,
    visionAvailableWindows,
    visionLive,
    visionSetup,
    visionWindowTarget
  } from './monitor';

  let { city }: { city: City } = $props();

  let templates = $state<string[]>([]);
  let custom = $state<string[]>([]);
  let calibrating = $state(false);
  let countdownSeconds = $state(0);
  let countdownMsg = $state('');
  let refreshingWins = $state(false);
  let rects = $state<Box[]>([]);
  let bounds = $state<Box>([0, 0, 0, 0]);
  let source: HTMLCanvasElement | undefined;
  let modal: HTMLDialogElement | undefined = $state();
  let stageEl: HTMLDivElement | undefined = $state();
  let board: HTMLCanvasElement | undefined = $state();
  let zoom = $state(1);
  let fitZoom = $state(1);
  let drag: number[] | undefined;
  let mounted = true;
  let wasMaximizedBeforeCalib: boolean | null = null;

  let isManualMode = $derived($visionSetup?.mode === 'manual');

  let cardsView = $derived(
    ([0, 1] as const).map((kind) => {
      const val = kind === 0 ? $visionLive.lotValue : $visionLive.builtValue;
      const isZero = kind === 0 ? $visionLive.lotZero : $visionLive.builtZero;
      const shot = kind === 0 ? $visionLive.lotShot : $visionLive.builtShot;
      const num = numberBR(val);
      const textOut = preview(val, templates, kind);
      return { kind, val, isZero, shot, num, textOut };
    })
  );

  $effect(() => {
    const loaded = loadCityVisionTemplates(city);
    templates = loaded;
    custom = loaded.slice();
    ensureVisionSetupLoaded(city.id);
  });

  async function loadOpenWindows() {
    if (!tauriService.isNative || refreshingWins) return;
    refreshingWins = true;
    try {
      await refreshVisionWindows();
    } finally {
      refreshingWins = false;
    }
  }

  function handleWindowSelectChange(e: Event) {
    const raw = (e.currentTarget as HTMLSelectElement).value;
    if (raw === 'auto') {
      setVisionWindowTarget({ selection: 'auto', hwnd: null, title: '' });
      notify('Vision configurado para reconhecer o GeoSystem automaticamente.');
      return;
    }
    const hwnd = Number(raw);
    const found = $visionAvailableWindows.find((w) => w.hwnd === hwnd);
    setVisionWindowTarget({
      selection: 'window',
      hwnd: Number.isFinite(hwnd) ? hwnd : null,
      title: found?.title ?? ''
    });
    if (found) {
      notify(`Janela selecionada: ${found.title}`);
    }
  }

  function resetBoard() {
    source = undefined;
    if (board) {
      board.width = 1;
      board.height = 1;
    }
    drag = undefined;
  }

  async function restoreWindowAfterCalibration() {
    if (!tauriService.isNative || wasMaximizedBeforeCalib === null) return;
    const shouldStayMaximized = wasMaximizedBeforeCalib;
    wasMaximizedBeforeCalib = null;
    if (!shouldStayMaximized) {
      await tauriService.setMaximized(false).catch(() => {});
      maximized.set(false);
      await dockWindow(false).catch(() => {});
    }
  }

  function closeCalibration() {
    if (modal?.open) modal.close();
    resetBoard();
    calibrating = false;
    countdownSeconds = 0;
    visionBusy.set(false);
    void restoreWindowAfterCalibration();
  }

  function draw(temp?: Box) {
    if (!source || !board) return;
    const ctx = board.getContext('2d')!;
    ctx.drawImage(source, 0, 0);
    const list = [...rects, ...(temp ? [temp] : [])];
    for (const [i, r] of list.entries()) {
      const color = i === 0 ? '#0284c7' : '#ea580c';
      const fill = i === 0 ? 'rgba(2, 132, 199, 0.18)' : 'rgba(234, 88, 12, 0.18)';
      ctx.save();
      ctx.lineWidth = Math.max(2, Math.round(2 / Math.max(0.4, zoom)));
      ctx.strokeStyle = color;
      ctx.fillStyle = fill;
      ctx.fillRect(...r);
      ctx.strokeRect(...r);

      const hs = Math.max(4, Math.round(5 / Math.max(0.5, zoom)));
      ctx.fillStyle = '#ffffff';
      for (const [cx, cy] of [
        [r[0], r[1]],
        [r[0] + r[2], r[1]],
        [r[0], r[1] + r[3]],
        [r[0] + r[2], r[1] + r[3]]
      ]) {
        ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
        ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
      }

      const tag = i === 0 ? '1 · Lote (cima)' : '2 · Construção (baixo)';
      const fontSize = Math.max(12, Math.round(13 / Math.max(0.5, zoom)));
      ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      const tw = ctx.measureText(tag).width + 12;
      const th = fontSize + 7;
      const ty = r[1] >= th + 4 ? r[1] - 4 : r[1] + r[3] + th + 4;
      ctx.fillStyle = color;
      ctx.fillRect(r[0], ty - th, tw, th);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, r[0] + 6, ty - 5);
      ctx.restore();
    }
  }

  function point(e: PointerEvent): [number, number] {
    if (!board) return [0, 0];
    const b = board.getBoundingClientRect();
    if (!b.width || !b.height) return [0, 0];
    return [
      Math.max(0, Math.min(board.width, Math.round(((e.clientX - b.left) * board.width) / b.width))),
      Math.max(0, Math.min(board.height, Math.round(((e.clientY - b.top) * board.height) / b.height)))
    ];
  }

  function handlePointerMove(e: PointerEvent, finish = false) {
    if (!drag) return;
    const [x, y] = point(e);
    const box: Box = [
      Math.min(drag[0], x),
      Math.min(drag[1], y),
      Math.abs(drag[0] - x),
      Math.abs(drag[1] - y)
    ];
    if (!finish) {
      draw(box);
      return;
    }
    drag = undefined;
    if (box[2] >= 12 && box[3] >= 7 && box[2] <= 480 && box[3] <= 120 && rects.length < 2) {
      rects = [...rects, box];
    }
    draw();
  }

  async function applyZoomAtPoint(nextZoom: number, clientX?: number, clientY?: number) {
    const clamped = Math.max(0.15, Math.min(6, nextZoom));
    if (!stageEl || Math.abs(clamped - zoom) < 0.001) {
      zoom = clamped;
      return;
    }
    const prevZoom = zoom;
    const rect = stageEl.getBoundingClientRect();
    const mx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const my = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    const imgX = (stageEl.scrollLeft + mx) / prevZoom;
    const imgY = (stageEl.scrollTop + my) / prevZoom;

    zoom = clamped;
    await tick();
    if (stageEl) {
      stageEl.scrollLeft = Math.max(0, imgX * clamped - mx);
      stageEl.scrollTop = Math.max(0, imgY * clamped - my);
    }
    draw();
  }

  function handleStageWheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    void applyZoomAtPoint(zoom * factor, e.clientX, e.clientY);
  }

  function computeFitZoom() {
    if (!stageEl || !bounds[2] || !bounds[3]) return 1;
    const availW = Math.max(320, stageEl.clientWidth - 24);
    const availH = Math.max(240, stageEl.clientHeight - 24);
    return Math.max(0.2, Math.min(1.15, Math.min(availW / bounds[2], availH / bounds[3])));
  }

  async function startCalibration() {
    if (calibrating || !tauriService.isNative) return;
    calibrating = true;
    rects = [];
    countdownMsg = '';
    countdownSeconds = 0;
    visionBusy.set(true);
    let opened = false;
    logEvent('vision', 'Iniciando calibração manual de tela');

    try {
      for (let n = 2; n > 0; n--) {
        countdownSeconds = n;
        countdownMsg = `Capturando a tela em ${n} s… deixe Lote e Construção visíveis.`;
        await new Promise((r) => setTimeout(r, 950));
        if (!mounted) return;
      }
      countdownSeconds = 0;
      const snap = await capture();
      bounds = snap.bounds;
      source = snap.canvas;

      if (!mounted || !source || !board || !modal) return;

      await setCompact(false).catch(() => {});
      wasMaximizedBeforeCalib = await tauriService.isMaximized();
      if (!wasMaximizedBeforeCalib) {
        await tauriService.setMaximized(true).catch(() => {});
        maximized.set(true);
      }
      await tauriService.showAndFocus().catch(() => {});

      countdownMsg = '';
      board.width = source.width;
      board.height = source.height;
      if (!modal.open) modal.showModal();
      opened = true;

      await tick();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      fitZoom = computeFitZoom();
      zoom = fitZoom;
      draw();
      logEvent('vision', `Tela de seleção aberta (${bounds[2]}x${bounds[3]}, zoom ${Math.round(zoom * 100)}%)`);
    } catch (e) {
      countdownMsg = `Seleção interrompida: ${String(e)}`;
      logEvent('vision', `Erro na calibração: ${String(e)}`, 'ERROR');
      void restoreWindowAfterCalibration();
    } finally {
      calibrating = false;
      countdownSeconds = 0;
      if (!opened) visionBusy.set(false);
    }
  }

  async function confirmCalibration() {
    if (!source || !validSelection(rects, bounds[2], bounds[3])) return;
    const capturedSource = source;
    const selectedRects = $state.snapshot(rects);
    const selectedBounds = $state.snapshot(bounds);
    closeCalibration();
    logEvent('vision', 'Calibração manual confirmada');
    await applyCalibrationCrops(capturedSource, selectedRects, selectedBounds);
    reactMascot('proud', 'connected');
    notify('Regiões de Lote e Construção salvas! O Vision permanecerá ativo.');
  }

  async function toggleRealtimeVision() {
    if ($visionActive) {
      deactivateVision();
      logEvent('vision', 'Vision desativado pelo usuário');
      reactMascot('wink', 'toggle');
      notify('Vision em tempo real desativado.');
      return;
    }
    await activateVision();
    logEvent('vision', 'Vision ativado em tempo real (detecção GeoSystem / Vincular Cadastro)');
    reactMascot('proud', 'connected');
    notify(
      isManualMode
        ? 'Vision ativo nas regiões calibradas!'
        : 'Vision ativo! Monitorando automaticamente o GeoSystem e a tela Vincular Cadastro.'
    );
  }

  async function copyLiveKind(kind: 0 | 1) {
    const val = kind === 0 ? $visionLive.lotValue : $visionLive.builtValue;
    const text = preview(val, templates, kind);
    if (!text) return;
    const n = numberBR(val);
    const signLabel = n && n < 0 ? 'redução' : 'aumento';
    await copyOrPasteText(text, `Vision · ${names[kind]} (${signLabel}: ${val} m²) copiado.`);
  }

  function saveTemplates() {
    if (!custom.every(validTemplate)) return;
    templates = custom.slice();
    saveCityVisionTemplates(city.id, templates);
    notify('Modelos de divergência do Vision salvos.');
  }

  function restoreTemplates() {
    const defaultsForCity = loadCityVisionTemplates({ ...city, id: '__default_probe__' });
    custom = city.items.length
      ? custom.map((_, i) => defaultsForCity[i])
      : defaultsForCity.slice();
  }

  onMount(() => {
    ensureVisionSetupLoaded(city.id);
    void loadOpenWindows();
    return () => {
      mounted = false;
      if (modal?.open) closeCalibration();
    };
  });
</script>

<section class="vision">
  <!-- Clean Hero Header -->
  <div class={['vision-hero', $visionActive && 'is-active']}>
    <div class="vision-hero-top">
      <div class="vision-hero-id">
        <button type="button" class="back-btn" onclick={() => showPage('divergences')}>← Voltar</button>
        <div class="vision-icon-badge" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </div>
        <div>
          <div class="vision-title-row">
            <h2>Vision</h2>
            <span class={['vision-live-pill', $visionActive ? 'on' : 'off']}>
              <span class="vision-dot" aria-hidden="true"></span>
              {$visionActive
                ? $visionLive.vincularOpen
                  ? 'Vincular Cadastro detectado'
                  : 'Procurando Vincular Cadastro'
                : 'Inativo'}
            </span>
          </div>
          {#if $prefs.showHelp}
            <small>
              Identifica automaticamente o GeoSystem e lê as duas Diferenças de <b>Vincular Cadastro</b> (1ª Lote · 2ª Construção).
            </small>
          {/if}
        </div>
      </div>

      <button
        type="button"
        class={['vision-power-btn', $visionActive ? 'active' : '']}
        disabled={calibrating || $visionBusy}
        onclick={() => void toggleRealtimeVision()}
      >
        {$visionActive ? 'Desativar' : 'Ativar Vision'}
      </button>
    </div>

    <!-- Target Window / Automatic GeoSystem Recognition -->
    <div class="geosystem-target-box">
      <div class="geosystem-target-head">
        <label class="field-label" style="margin:0;" for="vision-window-select">
          JANELA MONITORADA (GEOSYSTEM)
        </label>
        <div class="geosystem-badges">
          {#if isManualMode}
            <span class="mode-tag manual">Área manual</span>
          {:else}
            <span class="mode-tag auto">Detecção automática · Vincular Cadastro</span>
          {/if}
        </div>
      </div>

      <div class="geosystem-select-row">
        <select
          id="vision-window-select"
          aria-label="Escolher janela do GeoSystem"
          value={$visionWindowTarget.selection === 'window' && $visionWindowTarget.hwnd
            ? String($visionWindowTarget.hwnd)
            : 'auto'}
          disabled={!tauriService.isNative || calibrating}
          onchange={handleWindowSelectChange}
        >
          <option value="auto">
            Reconhecer GeoSystem automaticamente
            {$visionAvailableWindows.some((w) => w.isGeosystem) ? ' (GeoSystem detectado ✓)' : ''}
          </option>
          {#each $visionAvailableWindows as win (win.hwnd)}
            <option value={String(win.hwnd)}>
              {win.isGeosystem ? '★ ' : ''}{win.title}{win.hasVincularCadastro ? ' · [Vincular Cadastro]' : ''}
            </option>
          {/each}
        </select>

        <button
          type="button"
          class="tool-btn"
          disabled={!tauriService.isNative || refreshingWins}
          title="Atualizar lista de janelas abertas"
          onclick={() => void loadOpenWindows()}
        >
          {refreshingWins ? 'Lendo…' : 'Atualizar janelas'}
        </button>
      </div>
    </div>

    <div class="vision-hero-actions">
      {#if isManualMode}
        <button
          type="button"
          class="tool-btn primary-tint"
          disabled={calibrating || $visionBusy}
          onclick={() => switchToAutoGeosystemMode(city.id)}
        >
          <span>Usar detecção automática (Vincular Cadastro)</span>
        </button>
      {/if}

      <button
        type="button"
        class="tool-btn"
        disabled={calibrating || $visionBusy || !tauriService.isNative}
        onclick={() => void startCalibration()}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" />
        </svg>
        <span>{isManualMode ? 'Recalibrar área manual' : 'Calibrar área manual (opcional)'}</span>
      </button>

      {#if isManualMode}
        <button
          type="button"
          class="tool-btn ghost-danger"
          disabled={calibrating || $visionBusy}
          onclick={() => clearVisionSetup(city.id)}
        >
          <span>Limpar área manual</span>
        </button>
      {/if}
    </div>

    {#if countdownMsg}
      <div class="countdown-banner" role="status">
        {#if countdownSeconds > 0}
          <span class="countdown-ring">{countdownSeconds}</span>
        {/if}
        <span>{countdownMsg}</span>
      </div>
    {:else if $visionLive.message}
      <p class="status-note" role="status">{$visionLive.message}</p>
    {/if}
  </div>

  <!-- Lote (1ª Diferença - cima) & Construção (2ª Diferença - baixo) Cards -->
  <div class="vision-cards-grid">
    {#each cardsView as card (card.kind)}
      <article class={['vision-live-card', $visionActive && 'monitoring', card.kind === 0 ? 'kind-lot' : 'kind-built']}>
        <div class="card-head">
          <div class="card-title-group">
            <span class={['corner-tag', card.kind === 0 ? 'lot' : 'built']}>{card.kind + 1}</span>
            <div>
              <strong>{names[card.kind]}</strong>
              <small class="order-caption">
                {card.kind === 0 ? '1ª Diferença (superior)' : '2ª Diferença (inferior)'}
              </small>
            </div>
          </div>
          {#if card.num !== null}
            <span class={['delta-badge', card.num > 0 ? 'plus' : 'minus']}>
              {card.num > 0 ? `+${card.val} m²` : `${card.val} m²`}
            </span>
          {:else if card.isZero}
            <span class="delta-badge zero">0,00 m²</span>
          {/if}
        </div>

        <div class={['crop-frame', !card.shot && 'empty']}>
          {#if card.shot}
            <img src={card.shot} alt={`Leitura ao vivo de ${names[card.kind]}`} />
          {:else}
            <span>
              {$visionActive
                ? 'Aguardando a tela branca "Vincular Cadastro" exibir esta Diferença…'
                : 'Ative o Vision para detectar automaticamente no GeoSystem.'}
            </span>
          {/if}
        </div>

        <label class="value-field">
          <span>Diferença lida (m²)</span>
          <input
            type="text"
            placeholder={card.isZero ? '0,00 (sem divergência)' : 'Ex.: -42,50 ou 18,30'}
            value={card.val}
            oninput={(e) => {
              if (!$visionActive) visionActive.set(true);
              setManualVisionValue(card.kind, (e.currentTarget as HTMLInputElement).value);
            }}
          />
        </label>

        <div class="auto-preview-box">
          {#if card.textOut}
            <p class="preview-ready">{card.textOut}</p>
          {:else if card.isZero}
            <p class="preview-muted">0,00 m² — nenhuma divergência de área detectada.</p>
          {:else}
            <p class="preview-muted">
              A divergência de {names[card.kind].toLowerCase()} aparecerá aqui pronta automaticamente.
            </p>
          {/if}
        </div>

        <button
          type="button"
          class="copy-direct-btn"
          disabled={!card.textOut}
          onclick={() => void copyLiveKind(card.kind)}
        >
          Copiar {names[card.kind]}
        </button>
      </article>
    {/each}
  </div>

  <!-- Collapsible Custom Templates -->
  <details class="templates-drawer">
    <summary>Modelos de texto ({city.name || 'Padrão'})</summary>
    <div class="templates-grid">
      {#each labels as labelName, i (labelName)}
        <label>
          <span>{labelName}</span>
          <textarea rows="2" bind:value={custom[i]}></textarea>
        </label>
      {/each}
    </div>
    <div class="vision-hero-actions" style="margin-top:8px;">
      <button type="button" class="tool-btn primary-tint" disabled={!custom.every(validTemplate)} onclick={saveTemplates}>
        Salvar modelos
      </button>
      <button type="button" class="tool-btn" onclick={restoreTemplates}>
        Restaurar padrão
      </button>
    </div>
  </details>
</section>

<!-- Fullscreen-sized Optional Manual Calibration Modal with Ctrl + Scroll Zoom -->
<dialog
  class="calib-dialog"
  bind:this={modal}
  onclose={closeCalibration}
  oncancel={(e) => {
    e.preventDefault();
    closeCalibration();
  }}
>
  <div class="calib-header">
    <div class="calib-steps">
      <span class={['calib-step-pill', rects.length === 0 && 'current', rects.length >= 1 && 'done']}>
        {rects.length >= 1 ? '✓' : '1'} Lote
      </span>
      <span class="calib-arrow" aria-hidden="true">→</span>
      <span class={['calib-step-pill built', rects.length === 1 && 'current', rects.length >= 2 && 'done']}>
        {rects.length >= 2 ? '✓' : '2'} Construção
      </span>
      <span class="calib-instruction">
        {#if rects.length === 0}
          Arraste sobre o número de Diferença do <strong>Lote</strong> (superior)
        {:else if rects.length === 1}
          Agora arraste sobre o número de Diferença da <strong>Construção</strong> (inferior)
        {:else}
          Tudo selecionado! Clique em <strong>Salvar e ativar</strong>.
        {/if}
      </span>
    </div>

    <div class="calib-controls">
      <div class="zoom-group" aria-label="Controles de zoom">
        <button type="button" class="zoom-btn" title="Diminuir zoom" onclick={() => void applyZoomAtPoint(zoom / 1.25)}>−</button>
        <span class="zoom-pct">{Math.round(zoom * 100)}%</span>
        <button type="button" class="zoom-btn" title="Aumentar zoom" onclick={() => void applyZoomAtPoint(zoom * 1.25)}>+</button>
        <button type="button" class="zoom-btn text" onclick={() => void applyZoomAtPoint(fitZoom)}>Ajustar</button>
        <button type="button" class="zoom-btn text" onclick={() => void applyZoomAtPoint(1)}>100%</button>
      </div>

      <span class="zoom-hint-chip">Ctrl + Scroll · Zoom</span>

      <button
        type="button"
        class="tool-btn"
        disabled={!rects.length}
        onclick={() => {
          rects = rects.slice(0, -1);
          draw();
        }}
      >
        Desfazer
      </button>
      <button type="button" class="tool-btn" onclick={closeCalibration}>Cancelar</button>
      <button
        type="button"
        class="vision-power-btn"
        disabled={rects.length !== 2 || !validSelection(rects, bounds[2], bounds[3])}
        onclick={() => void confirmCalibration()}
      >
        Salvar e ativar
      </button>
    </div>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="stage" bind:this={stageEl} onwheel={handleStageWheel}>
    <canvas
      bind:this={board}
      style:width={bounds[2] ? `${bounds[2] * zoom}px` : '100%'}
      onpointerdown={(e) => {
        if (rects.length < 2 && board) {
          board.setPointerCapture(e.pointerId);
          drag = point(e);
        }
      }}
      onpointermove={(e) => handlePointerMove(e)}
      onpointerup={(e) => handlePointerMove(e, true)}
      onpointercancel={() => {
        drag = undefined;
        draw();
      }}
    ></canvas>
  </div>
</dialog>

<style>
  .vision,
  .calib-dialog {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-primary);
  }

  .vision {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 6px 4px 14px 0;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .vision-hero {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    box-shadow: 0 3px 14px rgba(24, 48, 68, 0.045);
    transition: border-color 0.22s ease, box-shadow 0.22s ease;
  }

  .vision-hero.is-active {
    border-color: rgba(34, 139, 94, 0.42);
    box-shadow: 0 4px 18px rgba(34, 139, 94, 0.08);
  }

  .vision-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .vision-hero-id {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .vision-icon-badge {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
    flex-shrink: 0;
  }

  .vision-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .vision-title-row h2 {
    font-size: 15.5px;
    margin: 0;
    letter-spacing: -0.2px;
  }

  .vision-hero-id small {
    display: block;
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-top: 2px;
  }

  .geosystem-target-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-card);
    border: 1px solid var(--border-subtle);
  }

  .geosystem-target-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .geosystem-select-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .geosystem-select-row select {
    flex: 1 1 200px;
    min-width: 0;
    padding: 7px 10px;
    font-size: 11.5px;
  }

  .mode-tag {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
  }

  .mode-tag.auto {
    background: rgba(34, 139, 94, 0.14);
    color: var(--success);
  }

  .mode-tag.manual {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .order-caption {
    display: block;
    font-size: 9.5px;
    color: var(--ink-muted);
    line-height: 1.2;
  }

  .vision-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10px;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: var(--radius-pill);
  }

  .vision-live-pill.on {
    background: rgba(34, 139, 94, 0.14);
    color: var(--success);
  }

  .vision-live-pill.off {
    background: var(--surface-subtle);
    color: var(--ink-muted);
    border: 1px solid var(--border-subtle);
  }

  .vision-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: currentColor;
  }

  .vision-live-pill.on .vision-dot {
    animation: visionPulse 1.5s ease-in-out infinite;
  }

  @keyframes visionPulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.4;
      transform: scale(1.25);
    }
  }

  .vision-hero-actions {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .back-btn,
  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 11px;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    border-radius: var(--radius-md);
    background: var(--surface-card);
    color: var(--ink-primary);
    border: 1px solid var(--border-control);
    cursor: pointer;
    transition: border-color 0.18s ease, background 0.18s ease, transform 0.14s ease;
  }

  .back-btn:hover:not(:disabled),
  .tool-btn:hover:not(:disabled) {
    border-color: var(--accent);
    transform: translateY(-1px);
  }

  .tool-btn.primary-tint {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: rgba(60, 98, 124, 0.36);
  }

  .tool-btn.ghost-danger {
    color: #c62828;
    border-color: rgba(198, 40, 40, 0.28);
  }

  .vision-power-btn {
    padding: 7px 15px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    border-radius: var(--radius-md);
    border: 1px solid var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(45, 98, 136, 0.22);
    transition: background 0.18s ease, border-color 0.18s ease, transform 0.14s ease;
  }

  .vision-power-btn:hover:not(:disabled) {
    transform: translateY(-1px);
  }

  .vision-power-btn.active {
    background: rgba(200, 48, 35, 0.12);
    border-color: rgba(200, 48, 35, 0.45);
    color: #c62828;
    box-shadow: none;
  }

  :global([data-theme='dark']) .vision-power-btn.active {
    background: rgba(229, 83, 75, 0.18);
    color: #ff7b72;
  }

  .vision-power-btn.active:hover:not(:disabled) {
    background: #c62828;
    border-color: #c62828;
    color: #ffffff;
  }

  button:disabled {
    opacity: 0.48;
    cursor: default;
  }

  .countdown-banner {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 11px;
    border-radius: var(--radius-md);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11.5px;
    font-weight: 700;
  }

  .countdown-ring {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11.5px;
    font-weight: 800;
    flex-shrink: 0;
  }

  .status-note {
    margin: 0;
    font-size: 10.5px;
    color: var(--ink-muted);
    padding-top: 2px;
  }

  .vision-cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));
    gap: 10px;
  }

  .vision-live-card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px 13px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    box-shadow: 0 2px 10px rgba(24, 48, 68, 0.035);
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
  }

  .vision-live-card.monitoring.kind-lot {
    border-color: rgba(2, 132, 199, 0.42);
  }

  .vision-live-card.monitoring.kind-built {
    border-color: rgba(234, 88, 12, 0.42);
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .card-title-group {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .card-title-group strong {
    font-size: 13px;
  }

  .corner-tag {
    width: 21px;
    height: 21px;
    border-radius: 7px;
    display: grid;
    place-items: center;
    font-size: 11px;
    font-weight: 800;
    color: #fff;
    flex-shrink: 0;
  }

  .corner-tag.lot {
    background: #0284c7;
  }

  .corner-tag.built {
    background: #ea580c;
  }

  .delta-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
  }

  .delta-badge.plus {
    background: rgba(34, 139, 94, 0.14);
    color: var(--success);
  }

  .delta-badge.minus {
    background: rgba(234, 88, 12, 0.14);
    color: #c2410c;
  }

  .delta-badge.zero {
    background: var(--surface-subtle);
    color: var(--ink-muted);
  }

  .crop-frame {
    height: 52px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 5px 8px;
    overflow: hidden;
  }

  .crop-frame.empty {
    border-style: dashed;
    border-color: var(--border-control);
  }

  .crop-frame img {
    max-height: 42px;
    max-width: 100%;
    object-fit: contain;
    border-radius: 4px;
  }

  .crop-frame span {
    font-size: 10.5px;
    color: var(--ink-muted);
    text-align: center;
  }

  .value-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .value-field span {
    font-size: 9.5px;
    font-weight: 700;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .value-field input {
    width: 100%;
    padding: 7px 10px;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-input);
    color: var(--ink-primary);
  }

  .auto-preview-box {
    flex: 1;
    padding: 9px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
  }

  .preview-ready {
    margin: 0;
    font-size: 11px;
    line-height: 1.48;
    color: var(--ink-primary);
  }

  .preview-muted {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.42;
    color: var(--ink-muted);
  }

  .copy-direct-btn {
    padding: 7px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--accent);
    font: inherit;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.16s ease, border-color 0.16s ease;
  }

  .copy-direct-btn:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .templates-drawer {
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    padding: 10px 12px;
    flex-shrink: 0;
  }

  .templates-drawer summary {
    cursor: pointer;
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
  }

  .templates-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 8px;
    margin-top: 8px;
  }

  .templates-grid label {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .templates-grid label span {
    font-size: 10px;
    font-weight: 700;
    color: var(--ink-muted);
  }

  .templates-grid textarea {
    width: 100%;
    padding: 6px 8px;
    font: inherit;
    font-size: 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-input);
    color: var(--ink-primary);
    resize: vertical;
  }

  /* Full-size Calibration Dialog */
  .calib-dialog {
    margin: auto;
    width: 98vw;
    max-width: 98vw;
    height: 96vh;
    max-height: 96vh;
    border-radius: var(--radius-modal);
    background: var(--surface-modal);
    border: 1px solid var(--border-subtle);
    padding: 10px 12px;
    box-shadow: 0 22px 60px rgba(8, 18, 28, 0.45);
  }

  .calib-dialog[open] {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .calib-dialog::backdrop {
    background: rgba(12, 22, 34, 0.78);
    backdrop-filter: blur(3px);
  }

  .calib-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .calib-steps {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .calib-step-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    font-size: 11px;
    font-weight: 700;
    background: var(--surface-subtle);
    color: var(--ink-muted);
    border: 1px solid var(--border-subtle);
  }

  .calib-step-pill.current {
    background: rgba(2, 132, 199, 0.14);
    border-color: #0284c7;
    color: #0284c7;
  }

  .calib-step-pill.built.current {
    background: rgba(234, 88, 12, 0.14);
    border-color: #ea580c;
    color: #ea580c;
  }

  .calib-step-pill.done {
    background: rgba(34, 139, 94, 0.14);
    border-color: rgba(34, 139, 94, 0.4);
    color: var(--success);
  }

  .calib-arrow {
    color: var(--ink-muted);
    font-size: 11px;
  }

  .calib-instruction {
    font-size: 11.5px;
    color: var(--ink-secondary);
    margin-left: 4px;
  }

  .calib-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .zoom-group {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid var(--border-control);
  }

  .zoom-btn {
    min-width: 26px;
    height: 26px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--ink-primary);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.14s ease;
  }

  .zoom-btn.text {
    font-size: 10.5px;
    font-weight: 600;
  }

  .zoom-btn:hover {
    background: var(--surface-card);
  }

  .zoom-pct {
    min-width: 42px;
    text-align: center;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent);
  }

  .zoom-hint-chip {
    font-size: 10px;
    font-weight: 600;
    color: var(--ink-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    padding: 4px 8px;
    border-radius: var(--radius-pill);
  }

  .stage {
    overflow: auto;
    flex: 1;
    min-height: 0;
    background: #16202a;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    padding: 8px;
  }

  canvas {
    touch-action: none;
    display: block;
    max-width: none;
    cursor: crosshair;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45);
  }
</style>
