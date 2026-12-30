<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { City } from '../../app/config';
  import { tauriService } from '../../services/tauri';
  import { copyOrPasteText, notify, prefs, reactMascot } from '../../app/state';
  import { setCompact, showPage } from '../../app/navigation';
  import { capture, visionBusy, type Box } from './screen';
  import { labels, names, numberBR, preview, validSelection, validTemplate } from './logic.mjs';
  import {
    activateVision,
    applyCalibrationCrops,
    clearVisionSetup,
    deactivateVision,
    ensureVisionSetupLoaded,
    loadCityVisionTemplates,
    saveCityVisionTemplates,
    setManualVisionValue,
    setVisionTrackingEnabled,
    visionActive,
    visionLive,
    visionSetup
  } from './monitor';

  let { city }: { city: City } = $props();

  let templates = $state<string[]>([]);
  let custom = $state<string[]>([]);
  let calibrating = $state(false);
  let demoCapture = $state(false);
  let countdownMsg = $state('');
  let rects = $state<Box[]>([]);
  let bounds = $state<Box>([0, 0, 0, 0]);
  let source: HTMLCanvasElement | undefined;
  let modal: HTMLDialogElement | undefined = $state();
  let board: HTMLCanvasElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let zoom = $state(1);
  let drag: number[] | undefined;
  let mounted = true;

  $effect(() => {
    const loaded = loadCityVisionTemplates(city);
    templates = loaded;
    custom = loaded.slice();
    ensureVisionSetupLoaded(city.id);
  });

  function resetBoard() {
    source = undefined;
    if (board) {
      board.width = 1;
      board.height = 1;
    }
    drag = undefined;
  }

  function closeCalibration() {
    if (modal?.open) modal.close();
    resetBoard();
    calibrating = false;
    visionBusy.set(false);
  }

  function draw(temp?: Box) {
    if (!source || !board) return;
    const ctx = board.getContext('2d')!;
    ctx.drawImage(source, 0, 0);
    const list = [...rects, ...(temp ? [temp] : [])];
    for (const [i, r] of list.entries()) {
      const color = i === 0 ? '#0084b4' : '#d95b16';
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.fillStyle = i === 0 ? 'rgba(0, 132, 180, 0.14)' : 'rgba(217, 91, 22, 0.14)';
      ctx.fillRect(...r);
      ctx.strokeRect(...r);
      const tag = i === 0 ? '1 · Lote' : '2 · Construção';
      ctx.font = 'bold 12px sans-serif';
      const tw = ctx.measureText(tag).width + 10;
      const ty = Math.max(16, r[1] - 4);
      ctx.fillStyle = color;
      ctx.fillRect(r[0], ty - 14, tw, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, r[0] + 5, ty - 2);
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

  async function startCalibration(file?: File) {
    if (calibrating) return;
    calibrating = true;
    demoCapture = Boolean(file);
    rects = [];
    countdownMsg = '';
    visionBusy.set(true);
    let opened = false;

    try {
      if (file) {
        if (file.size > 16_000_000) throw Error('Escolha uma imagem de até 16 MB.');
        const image = await createImageBitmap(file);
        if (image.width * image.height > 17_000_000) {
          image.close();
          throw Error('Use uma imagem com resolução menor.');
        }
        source = document.createElement('canvas');
        source.width = image.width;
        source.height = image.height;
        source.getContext('2d')!.drawImage(image, 0, 0);
        image.close();
        bounds = [0, 0, source.width, source.height];
      } else {
        for (let n = 3; n > 0; n--) {
          countdownMsg = `Deixe a tela com Lote e Construção visível. Capturando em ${n} s…`;
          await new Promise((r) => setTimeout(r, 1000));
          if (!mounted) return;
        }
        const snap = await capture();
        bounds = snap.bounds;
        source = snap.canvas;
        if (tauriService.isNative) {
          await setCompact(false).catch(() => {});
          await tauriService.showAndFocus().catch(() => {});
        }
      }
      if (!mounted || !source || !board || !modal) return;
      countdownMsg = '';
      board.width = source.width;
      board.height = source.height;
      draw();
      if (!modal.open) modal.showModal();
      opened = true;
      await tick();
      const avail = Math.max(260, (modal.clientWidth || window.innerWidth) - 40);
      zoom = Math.max(0.15, Math.min(1, avail / board.width));
    } catch (e) {
      countdownMsg = `Seleção interrompida: ${String(e)}`;
    } finally {
      calibrating = false;
      if (!opened) visionBusy.set(false);
    }
  }

  async function confirmCalibration() {
    if (!source || !validSelection(rects, bounds[2], bounds[3])) return;
    const capturedSource = source;
    const selectedRects = $state.snapshot(rects);
    const selectedBounds = $state.snapshot(bounds);
    const isDemo = demoCapture;
    closeCalibration();
    await applyCalibrationCrops(capturedSource, selectedRects, selectedBounds, isDemo);
    reactMascot('proud', 'connected');
    notify(
      isDemo
        ? 'Vision ativado com a imagem de teste.'
        : 'Lote e Construção salvos! O Vision permanecerá lendo em tempo real até você desativar.'
    );
  }

  async function toggleRealtimeVision() {
    if ($visionActive) {
      deactivateVision();
      reactMascot('wink', 'toggle');
      notify('Vision em tempo real desativado.');
      return;
    }
    if (!$visionSetup) {
      if (tauriService.isNative) {
        await startCalibration();
      } else {
        fileInput?.click();
      }
      return;
    }
    await activateVision();
    reactMascot('proud', 'connected');
    notify('Vision ativo em tempo real! Divergências de Lote e Construção serão ajustadas automaticamente.');
  }

  function liveOutput(kind: 0 | 1): string {
    const val = kind === 0 ? $visionLive.lotValue : $visionLive.builtValue;
    return preview(val, templates, kind);
  }

  async function copyLiveKind(kind: 0 | 1) {
    const text = liveOutput(kind);
    if (!text) return;
    const val = kind === 0 ? $visionLive.lotValue : $visionLive.builtValue;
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
    return () => {
      mounted = false;
      // Intentionally do NOT deactivateVision() on unmount:
      // Vision stays permanently active in the background until explicitly deactivated!
      if (modal?.open) closeCalibration();
    };
  });
</script>

<section class="vision">
  <div class="vision-top">
    <div class="vision-head-left">
      <button type="button" class="back-btn" onclick={() => showPage('divergences')}>← Voltar</button>
      <div>
        <div class="vision-title-row">
          <h2>Vision</h2>
          <span class={['vision-live-pill', $visionActive ? 'on' : 'off']}>
            <span class="vision-dot" aria-hidden="true"></span>
            {$visionActive ? ($visionLive.demo ? 'Ativo · Teste' : 'Ativo em tempo real') : 'Inativo'}
          </span>
        </div>
        {#if $prefs.showHelp}
          <small>Lê Lote e Construção continuamente e ajusta as divergências em tempo real.</small>
        {/if}
      </div>
    </div>

    <button
      type="button"
      class={['vision-power-btn', $visionActive ? 'active' : '']}
      disabled={calibrating || $visionBusy}
      onclick={() => void toggleRealtimeVision()}
    >
      {$visionActive ? 'Desativar Vision' : 'Ativar em tempo real'}
    </button>
  </div>

  <div class="vision-toolbar">
    <button
      type="button"
      class="tool-btn"
      disabled={calibrating || $visionBusy || !tauriService.isNative}
      onclick={() => void startCalibration()}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" />
      </svg>
      <span>{$visionSetup ? 'Alterar seleção na tela' : 'Selecionar na tela'}</span>
    </button>

    <button
      type="button"
      class="tool-btn"
      disabled={calibrating || $visionBusy}
      onclick={() => fileInput?.click()}
    >
      <span>Testar imagem</span>
    </button>

    {#if $visionSetup}
      <label class="tracker-toggle" title="Procura automaticamente onde foi parar a Diferença caso a tela role ou mude de posição">
        <input
          type="checkbox"
          checked={$visionSetup.track !== false}
          onchange={(e) => setVisionTrackingEnabled((e.currentTarget as HTMLInputElement).checked)}
        />
        <span>Tracker automático</span>
      </label>

      <button
        type="button"
        class="tool-btn ghost-danger"
        disabled={calibrating || $visionBusy}
        onclick={() => clearVisionSetup(city.id)}
      >
        <span>Limpar seleção</span>
      </button>
    {/if}

    <input
      hidden
      type="file"
      accept="image/png,image/jpeg,image/webp"
      bind:this={fileInput}
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (f) void startCalibration(f);
      }}
    />
  </div>

  {#if countdownMsg}
    <p class="status-msg" role="status">{countdownMsg}</p>
  {:else if $visionLive.message}
    <p class="status-msg subtle" role="status">{$visionLive.message}</p>
  {/if}

  <div class="vision-cards-grid">
    {#each [0, 1] as kind (kind)}
      {@const val = kind === 0 ? $visionLive.lotValue : $visionLive.builtValue}
      {@const isZero = kind === 0 ? $visionLive.lotZero : $visionLive.builtZero}
      {@const shot = kind === 0 ? $visionLive.lotShot : $visionLive.builtShot}
      {@const tracked = kind === 0 ? $visionLive.lotTracked : $visionLive.builtTracked}
      {@const num = numberBR(val)}
      {@const textOut = liveOutput(kind as 0 | 1)}
      <article class={['vision-live-card', $visionActive && 'monitoring']}>
        <div class="card-head">
          <div class="card-title-group">
            <span class={['corner-tag', kind === 0 ? 'lot' : 'built']}>{kind + 1}</span>
            <strong>{names[kind]}</strong>
            {#if tracked}
              <span class="delta-badge zero">Rastreado</span>
            {/if}
          </div>
          {#if num !== null}
            <span class={['delta-badge', num > 0 ? 'plus' : 'minus']}>
              {num > 0 ? 'Aumento' : 'Redução'}
            </span>
          {:else if isZero}
            <span class="delta-badge zero">0,00 m²</span>
          {/if}
        </div>

        {#if shot}
          <div class="crop-preview">
            <img src={shot} alt={`Recorte em tempo real de ${names[kind]}`} />
          </div>
        {:else}
          <div class="crop-placeholder">
            <span>
              {$visionSetup
                ? 'Ative o Vision para iniciar a leitura contínua.'
                : 'Nenhuma área selecionada na tela.'}
            </span>
          </div>
        {/if}

        <label class="value-field">
          <span>Leitura atual (m²)</span>
          <input
            type="text"
            placeholder={isZero ? '0,00 (sem divergência)' : 'Aguardando leitura… (ex: -42,50)'}
            value={val}
            oninput={(e) => {
              if (!$visionActive) visionActive.set(true);
              setManualVisionValue(kind as 0 | 1, (e.currentTarget as HTMLInputElement).value);
            }}
          />
        </label>

        <div class="auto-preview-box">
          {#if textOut}
            <p class="preview-ready">{textOut}</p>
          {:else if isZero}
            <p class="preview-muted">Leitura 0,00 m² — sem divergência de área.</p>
          {:else}
            <p class="preview-muted">
              Assim que um valor diferente de zero aparecer na tela, a divergência será montada automaticamente.
            </p>
          {/if}
        </div>

        <button
          type="button"
          class="copy-direct-btn"
          disabled={!textOut}
          onclick={() => void copyLiveKind(kind as 0 | 1)}
        >
          Copiar divergência de {names[kind]}
        </button>
      </article>
    {/each}
  </div>

  <details class="templates-drawer">
    <summary>Modelos automáticos de Lote e Construção ({city.name || 'Padrão'})</summary>
    <div class="templates-grid">
      {#each labels as labelName, i (labelName)}
        <label>
          <span>{labelName}</span>
          <textarea rows="2" bind:value={custom[i]}></textarea>
        </label>
      {/each}
    </div>
    <div class="vision-toolbar" style="margin-top:8px;">
      <button type="button" class="tool-btn primary-soft" disabled={!custom.every(validTemplate)} onclick={saveTemplates}>
        Salvar modelos
      </button>
      <button type="button" class="tool-btn" onclick={restoreTemplates}>
        Restaurar padrão
      </button>
    </div>
  </details>
</section>

<dialog
  bind:this={modal}
  onclose={closeCalibration}
  oncancel={(e) => {
    e.preventDefault();
    closeCalibration();
  }}
>
  <div class="dialog-head">
    <div>
      <strong>
        {rects.length === 0
          ? 'Passo 1 de 2 · Selecione Lote'
          : rects.length === 1
            ? 'Passo 2 de 2 · Selecione Construção'
            : 'Áreas selecionadas · Pronto para ativar'}
      </strong>
      <p class="dialog-sub">
        Arraste um retângulo ao redor do valor de Diferença (mesmo que pegue um pedaço do texto, o Vision foca nos números).
      </p>
    </div>
    <button type="button" class="close-dialog" aria-label="Fechar seleção" onclick={closeCalibration}>×</button>
  </div>

  <div class="vision-toolbar" style="margin:6px 0;">
    <button type="button" class="tool-btn" onclick={() => (zoom = Math.max(0.1, zoom / 1.35))}>Zoom −</button>
    <button type="button" class="tool-btn" onclick={() => (zoom = Math.min(6, zoom * 1.35))}>Zoom +</button>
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
      {demoCapture ? 'Ativar com esta imagem' : 'Salvar e ativar'}
    </button>
  </div>

  <div class="stage">
    <canvas
      bind:this={board}
      style:width={bounds[2] ? bounds[2] * zoom + 'px' : '100%'}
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
  dialog {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-primary);
  }

  .vision {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 8px 4px 14px 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .vision-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .vision-head-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .vision-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .vision-title-row h2 {
    font-size: 15px;
    margin: 0;
  }

  .vision-head-left small {
    display: block;
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-top: 1px;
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
    background: var(--surface-card-strong);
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

  .tool-btn.primary-soft {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--accent);
  }

  .tool-btn.ghost-danger {
    color: #c62828;
    border-color: rgba(198, 40, 40, 0.3);
  }

  .vision-power-btn {
    padding: 7px 14px;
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
    opacity: 0.5;
    cursor: default;
  }

  .vision-toolbar {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .tracker-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface-card-strong);
    color: var(--ink-primary);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
  }

  .tracker-toggle input {
    accent-color: var(--accent);
    margin: 0;
  }

  .status-msg {
    margin: 0;
    padding: 7px 11px;
    border-radius: var(--radius-md);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11px;
    font-weight: 600;
  }

  .status-msg.subtle {
    background: var(--surface-subtle);
    color: var(--ink-secondary);
    border: 1px solid var(--border-subtle);
  }

  .vision-cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 10px;
  }

  .vision-live-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    box-shadow: 0 2px 10px rgba(24, 48, 68, 0.035);
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
  }

  .vision-live-card.monitoring {
    border-color: rgba(60, 110, 140, 0.42);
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

  .corner-tag {
    width: 20px;
    height: 20px;
    border-radius: 6px;
    display: grid;
    place-items: center;
    font-size: 10.5px;
    font-weight: 800;
    color: #fff;
  }

  .corner-tag.lot {
    background: #0084b4;
  }

  .corner-tag.built {
    background: #d95b16;
  }

  .delta-badge {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
  }

  .delta-badge.plus {
    background: rgba(34, 139, 94, 0.14);
    color: var(--success);
  }

  .delta-badge.minus {
    background: rgba(217, 91, 22, 0.14);
    color: #c95114;
  }

  .delta-badge.zero {
    background: var(--surface-subtle);
    color: var(--ink-muted);
  }

  .crop-preview,
  .crop-placeholder {
    height: 46px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px dashed var(--border-control);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px 8px;
    overflow: hidden;
  }

  .crop-preview img {
    max-height: 38px;
    max-width: 100%;
    object-fit: contain;
  }

  .crop-placeholder span {
    font-size: 10px;
    color: var(--ink-muted);
    text-align: center;
  }

  .value-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .value-field span {
    font-size: 10px;
    font-weight: 700;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .value-field input {
    width: 100%;
    padding: 6px 9px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-input);
    color: var(--ink-primary);
  }

  .auto-preview-box {
    flex: 1;
    padding: 8px 9px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
  }

  .preview-ready {
    margin: 0;
    font-size: 11px;
    line-height: 1.45;
    color: var(--ink-primary);
  }

  .preview-muted {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--ink-muted);
  }

  .copy-direct-btn {
    padding: 7px 10px;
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
    padding: 9px 12px;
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

  dialog {
    margin: auto;
    width: 96vw;
    max-width: 96vw;
    max-height: 94vh;
    border-radius: var(--radius-modal);
    background: var(--surface-modal);
    border: 1px solid var(--border-subtle);
    padding: 12px 14px;
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
    height: 92vh;
  }

  dialog::backdrop {
    background: rgba(16, 28, 42, 0.72);
    backdrop-filter: blur(2px);
  }

  .dialog-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .dialog-sub {
    margin: 2px 0 0;
    font-size: 11px;
    color: var(--ink-muted);
  }

  .close-dialog {
    padding: 2px 8px;
    font-size: 16px;
    line-height: 1.2;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    cursor: pointer;
  }

  .stage {
    overflow: auto;
    flex: 1;
    min-height: 0;
    background: #1e2830;
    border-radius: var(--radius-sm);
    margin-top: 6px;
  }

  canvas {
    touch-action: none;
    display: block;
    max-width: none;
    cursor: crosshair;
  }
</style>
