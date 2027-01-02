<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { preset, csv, totals } from './cadastro.mjs';
  import { recordProjectPanoramaRun } from '../oficina/panorama-store';

  type Layer = { key: string; name: string; fields: string[]; count: number; crs: string; units: string };
  type Row = { id: string; fid: string; issues: string[] };
  type Report = { total: number; rows: Row[] };

  const ROUTINES: { id: string; label: string; short: string; icon: string }[] = [
    {
      id: 'lots',
      label: 'Lotes sem tipo',
      short: 'Tipo de imóvel vazio',
      icon: 'M3 5h18v14H3zM3 10h18M9 5v14'
    },
    {
      id: 'blocks',
      label: 'Padrão QD',
      short: 'Numeração de quadras',
      icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'
    },
    {
      id: 'fields',
      label: 'Campos vazios',
      short: 'Atributos obrigatórios',
      icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'
    },
    {
      id: 'geometry',
      label: 'Geometrias',
      short: 'Polígonos inválidos/vazios',
      icon: 'M12 2l9 5v10l-9 5-9-5V7l9-5z'
    },
    {
      id: 'vertices',
      label: 'Vértices',
      short: 'Encaixe topológico',
      icon: 'M5 5circleM19 5M12 19M5 5l14 0-7 14-7-14z'
    },
    {
      id: 'find',
      label: 'Localizar ID',
      short: 'Ir para ID_SHAPE no mapa',
      icon: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3'
    }
  ];

  let {
    city,
    initial,
    searchId,
    prepare,
    onOpenBridgeSetup
  }: {
    city: string;
    initial: string;
    searchId: string;
    prepare: (text: string) => void;
    onOpenBridgeSetup?: () => void;
  } = $props();

  let layers = $state.raw<Layer[]>([]);
  let selected = $state('');
  let mode = $state('lots');
  let layer = $derived(layers.find((l) => l.key === selected));
  let config = $state({ id: '', required: [] as string[], block: '', geometry: false, topology: false });
  let report = $state.raw<Report>();
  let busy = $state(false);
  let msg = $state('');
  let digits = $state(3);
  let tolerance = $state(0);
  let code = $state('');
  let last = $state('');
  let notice = $state('');
  let head: HTMLElement | undefined = $state();
  let query = $state('');
  let limit = $state(40);

  const display = (v: string) => (/^\d+\.0+$/.test(v) ? v.split('.')[0] : v);

  let shown = $derived(
    report?.rows.filter(
      (r) =>
        !query ||
        r.id.toLowerCase().includes(query.trim().toLowerCase()) ||
        r.issues.some((i) => i.toLowerCase().includes(query.toLowerCase()))
    ) ?? []
  );

  let canExecute = $derived(
    Boolean(
      layer &&
        config.id &&
        !(mode === 'find' && !code.trim()) &&
        !((mode === 'lots' || mode === 'fields') && !config.required.length) &&
        !(mode === 'blocks' && !config.block) &&
        !(config.block && (!Number.isInteger(digits) || digits < 1 || digits > 12)) &&
        !(config.topology && !(tolerance >= 0))
    )
  );

  let currentRoutineLabel = $derived(ROUTINES.find((r) => r.id === mode)?.label ?? 'Conferência');

  async function top() {
    await tick();
    head?.closest('.hub-scroll-pane, .side-scroll')?.scrollTo(0, 0);
  }

  const call = <T,>(action: string, data: object = {}) =>
    invoke<T>('cadastro_qgis', { action, config: data });

  function reset() {
    notice = '';
    last = '';
    report = undefined;
    query = '';
    limit = 40;
    msg = '';
  }

  function pick(l?: Layer) {
    reset();
    selected = l?.key ?? '';
    tolerance = 0;
    if (l) config = preset(l, mode);
  }

  function choose(m: string) {
    mode = m;
    const target = m === 'blocks' ? 'quadras' : 'lotes';
    pick(layers.find((l) => l.name.toLowerCase() === target) ?? layer ?? layers[0]);
  }

  function toggleRequiredField(fieldName: string) {
    if (config.required.includes(fieldName)) {
      config.required = config.required.filter((f) => f !== fieldName);
    } else {
      config.required = [...config.required, fieldName];
    }
    reset();
  }

  async function refresh() {
    busy = true;
    reset();
    layers = [];
    try {
      layers = (await call<{ layers: Layer[] }>('layers')).layers;
      choose(mode);
      if (!layers.length) msg = 'Abra um projeto com camadas vetoriais no QGIS.';
    } catch (e) {
      msg = String(e);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    mode = initial || 'lots';
    code = searchId;
    digits = Number(localStorage.getItem('janus.qd.' + city)) || 3;
    void refresh();
  });

  async function run() {
    if (!layer) return;
    reset();
    busy = true;
    try {
      if (config.block) localStorage.setItem('janus.qd.' + city, String(digits));
      const res = await call<Report>('audit', {
        layer: selected,
        lookup: mode === 'find' ? code.trim() : '',
        ...$state.snapshot(config),
        digits: digits || 3,
        tolerance: config.topology ? tolerance : 0
      });
      res.rows.sort((a, b) => Number(!a.id) - Number(!b.id));
      report = res;

      if (mode === 'find' && res.rows.length === 1) {
        await zoom(res.rows[0]);
      } else if (mode !== 'find') {
        const issueCounts = new Map<string, number>();
        for (const r of res.rows) {
          for (const iss of r.issues) {
            issueCounts.set(iss, (issueCounts.get(iss) ?? 0) + 1);
          }
        }
        const totalIssues = res.rows.reduce((acc, r) => acc + Math.max(1, r.issues.length), 0);
        recordProjectPanoramaRun(city, {
          kind: 'qgis-cadastro',
          label: `QGIS · ${currentRoutineLabel}`,
          sourceName: layer.name,
          totalRecords: res.total,
          affectedRecords: res.rows.length,
          totalIssues,
          topIssueTypes: [...issueCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([label, count]) => ({ label, count })),
          sampleFindings: res.rows.slice(0, 20).map((r) => ({
            code: r.id ? display(r.id) : `FID ${r.fid}`,
            detail: r.issues.join(' · ')
          }))
        });
      }
    } catch (e) {
      msg = String(e);
    } finally {
      busy = false;
      void top();
    }
  }

  async function zoom(r: Row) {
    last = r.fid;
    notice = 'Centralizando no QGIS…';
    try {
      await call('zoom', { layer: selected, id: config.id, code: r.id, fid: r.fid });
      notice = 'Centralizado no mapa do QGIS ✓';
    } catch (e) {
      notice = String(e);
    }
  }

  function download() {
    if (!report) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv(report.rows)], { type: 'text/csv;charset=utf-8' }));
    a.download = `Janus-${layer?.name || 'QGIS'}-${mode}-ID_SHAPE.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
</script>

<div class="cad-root" bind:this={head}>
  {#if !report}
    <!-- Connection Status Card -->
    <div class={['qgis-conn-bar', layers.length > 0 ? 'connected' : 'disconnected']}>
      <div class="qgis-conn-info">
        <span class="qgis-dot" aria-hidden="true"></span>
        <div>
          <strong>
            {layers.length
              ? `QGIS conectado · ${layers.length} ${layers.length === 1 ? 'camada' : 'camadas'}`
              : 'Conexão com o QGIS'}
          </strong>
          <small>
            {busy
              ? 'Consultando camadas abertas no QGIS…'
              : layers.length
                ? 'Leitura direta via PyQGIS · sem enviar dados à IA'
                : msg || 'Abra o QGIS com o complemento Janus QGIS Bridge ativo.'}
          </small>
        </div>
      </div>

      <div class="qgis-conn-actions">
        <button type="button" class="cad-btn secondary" disabled={busy} onclick={refresh}>
          {busy ? 'Lendo…' : 'Atualizar'}
        </button>
        {#if !layers.length && onOpenBridgeSetup}
          <button type="button" class="cad-btn tint" onclick={onOpenBridgeSetup}>
            Ponte QGIS →
          </button>
        {/if}
      </div>
    </div>

    {#if layers.length > 0}
      <!-- 1-Click Routine Selector Grid -->
      <div class="cad-section">
        <span class="field-label" style="margin:0 0 6px;">1. ESCOLHA A ROTINA</span>
        <div class="routine-grid" role="radiogroup" aria-label="Rotinas de cadastro no QGIS">
          {#each ROUTINES as item (item.id)}
            <button
              type="button"
              role="radio"
              aria-checked={mode === item.id}
              class={['routine-card', mode === item.id && 'active']}
              disabled={busy}
              onclick={() => choose(item.id)}
            >
              <strong>{item.label}</strong>
              <small>{item.short}</small>
            </button>
          {/each}
        </div>
      </div>

      <!-- Layer & Parameters Card -->
      <fieldset class="cad-config-card" disabled={busy}>
        <span class="field-label" style="margin:0 0 6px;">2. CAMADA E CRITÉRIOS</span>

        <label class="cad-field">
          <span>Camada vetorial no QGIS</span>
          <select
            value={selected}
            onchange={(e) => pick(layers.find((l) => l.key === e.currentTarget.value))}
          >
            {#each layers as l (l.key)}
              <option value={l.key}>
                {l.name} ({l.count.toLocaleString('pt-BR')} feições)
              </option>
            {/each}
          </select>
        </label>

        {#if layer}
          <div class="crs-pill-row">
            <span class="crs-badge">{layer.crs || 'SRC não informado'}</span>
            <span class="crs-badge">{layer.units || 'unidade não informada'}</span>
          </div>

          {#if mode === 'find'}
            <label class="cad-field">
              <span>Código ID_SHAPE para localizar</span>
              <input
                type="text"
                placeholder="Ex.: 000123"
                bind:value={code}
                onkeydown={(e) => {
                  if (e.key === 'Enter' && canExecute && !busy) void run();
                }}
              />
            </label>
          {:else if mode === 'lots'}
            <label class="cad-field">
              <span>Campo de tipo do imóvel</span>
              <select
                value={config.required[0] || ''}
                onchange={(e) => {
                  config.required = e.currentTarget.value ? [e.currentTarget.value] : [];
                  reset();
                }}
              >
                <option value="">Escolha o campo…</option>
                {#each layer.fields as f (f)}
                  <option value={f}>{f}</option>
                {/each}
              </select>
            </label>
          {:else if mode === 'fields'}
            <div class="cad-field">
              <div class="field-row-head">
                <span>Campos que não podem estar vazios ({config.required.length})</span>
                {#if config.required.length > 0}
                  <button
                    type="button"
                    class="inline-mini-btn"
                    onclick={() => {
                      config.required = [];
                      reset();
                    }}
                  >
                    Limpar
                  </button>
                {/if}
              </div>
              <div class="fields-chip-grid">
                {#each layer.fields as f (f)}
                  <button
                    type="button"
                    class={['field-chip', config.required.includes(f) && 'selected']}
                    onclick={() => toggleRequiredField(f)}
                  >
                    {config.required.includes(f) ? '✓ ' : ''}{f}
                  </button>
                {/each}
              </div>
            </div>
          {:else if mode === 'blocks'}
            <div class="cad-two-cols">
              <label class="cad-field">
                <span>Campo da quadra (prefixo QD)</span>
                <select bind:value={config.block} onchange={reset}>
                  <option value="">Escolha o campo…</option>
                  {#each layer.fields as f (f)}
                    <option value={f}>{f}</option>
                  {/each}
                </select>
              </label>

              {#if config.block}
                <label class="cad-field">
                  <span>Dígitos após QD</span>
                  <input type="number" min="1" max="12" bind:value={digits} oninput={reset} />
                </label>
              {/if}
            </div>
            {#if config.block}
              <p class="cad-hint">
                Formato esperado: <b>QD {'1'.padStart(Math.min(digits || 1, 12), '0')}</b>. Códigos especiais entram para revisão manual.
              </p>
            {/if}
          {:else if mode === 'vertices'}
            {#if config.topology}
              <label class="cad-field">
                <span>Tolerância ({layer.units || 'somente exato'})</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={!layer.crs}
                  bind:value={tolerance}
                  oninput={reset}
                />
              </label>
              <p class="cad-hint">
                Zero verifica coincidência exata com a aresta vizinha. Junções em T podem ser válidas — o Janus nunca altera suas geometrias.
              </p>
            {/if}
          {:else}
            <p class="cad-hint">
              Verifica geometrias nulas, vazias, anéis abertos e auto-interseções via GEOS em todas as feições da camada.
            </p>
          {/if}

          <details class="id-drawer" open={!config.id}>
            <summary>
              <span>Campo identificador</span>
              <b>{config.id || 'Selecionar campo obrigatório'}</b>
            </summary>
            <label class="cad-field" style="margin-top:8px;">
              <span>Coluna de identificação (ID_SHAPE)</span>
              <select bind:value={config.id} onchange={reset}>
                <option value="">Escolha o campo…</option>
                {#each layer.fields as f (f)}
                  <option value={f}>{f}</option>
                {/each}
              </select>
            </label>
          </details>

          <button type="button" class="cad-submit-btn" disabled={!canExecute || busy} onclick={run}>
            {#if busy}
              Processando no QGIS…
            {:else if mode === 'find'}
              Localizar {code.trim() || 'ID_SHAPE'} no QGIS
            {:else}
              Conferir {layer.count.toLocaleString('pt-BR')} feições · {currentRoutineLabel}
            {/if}
          </button>
        {/if}
      </fieldset>
    {/if}
  {:else}
    <!-- Audit Results View -->
    <div class="cad-results-header">
      <div class="cad-results-top">
        <div>
          <span class="eyebrow">{currentRoutineLabel} · {layer?.name}</span>
          <h3>
            {#if mode === 'find'}
              {report.rows.length.toLocaleString('pt-BR')}
              {report.rows.length === 1 ? 'feição localizada' : 'feições localizadas'}
            {:else if report.rows.length === 0}
              Camada sem apontamentos!
            {:else}
              {report.rows.length.toLocaleString('pt-BR')}
              {report.rows.length === 1 ? 'feição para revisar' : 'feições para revisar'}
            {/if}
          </h3>
        </div>
        <button
          type="button"
          class="cad-btn secondary"
          onclick={() => {
            reset();
            void top();
          }}
        >
          ← Nova rotina
        </button>
      </div>

      <div class="cad-kpis">
        <div class="cad-kpi">
          <span>Conferidas</span>
          <strong>{report.total.toLocaleString('pt-BR')}</strong>
        </div>
        <div class="cad-kpi">
          <span>Apontamentos</span>
          <strong class={[report.rows.length > 0 ? 'warn' : 'ok']}>
            {report.rows.length.toLocaleString('pt-BR')}
          </strong>
        </div>
        {#if mode !== 'find' && report.total > 0}
          <div class="cad-kpi">
            <span>Conformidade</span>
            <strong class="ok">
              {Math.max(0, Math.min(100, ((report.total - report.rows.length) / report.total) * 100)).toFixed(1)}%
            </strong>
          </div>
        {/if}
      </div>

      <div class="cad-results-actions">
        {#if report.rows.length > 0}
          <button type="button" class="cad-btn tint" onclick={download}>
            Exportar CSV ({report.rows.length})
          </button>
        {/if}
        {#if mode !== 'find'}
          <button type="button" class="cad-btn secondary" onclick={() => prepare(totals(report!))}>
            Analisar totais na Conversa →
          </button>
        {/if}
      </div>

      {#if mode === 'find' && report.rows.length === 0}
        <p class="cad-empty-box">
          O código <b>{code}</b> não foi encontrado na coluna <b>{config.id}</b> desta camada.
        </p>
      {:else if mode === 'find' && report.rows.length > 1}
        <p class="cad-hint">
          Identificador repetido em {report.rows.length} feições. Confira o FID antes de centralizar.
        </p>
      {:else if mode !== 'find' && report.rows.length === 0}
        <p class="cad-ok-box">
          ✓ Todas as {report.total.toLocaleString('pt-BR')} feições passaram na verificação de <b>{currentRoutineLabel.toLowerCase()}</b>.
        </p>
      {/if}
    </div>

    {#if report.rows.length > 0}
      {#if report.rows.length > 1}
        <div class="cad-search-bar">
          <input
            type="search"
            aria-label="Filtrar ID_SHAPE ou ocorrência"
            placeholder="Filtrar por ID_SHAPE ou tipo de apontamento…"
            bind:value={query}
            oninput={() => (limit = 40)}
          />
          {#if query}
            <small>{shown.length} de {report.rows.length} exibidos</small>
          {/if}
        </div>
      {/if}

      <div class="cad-rows-list">
        {#each shown.slice(0, limit) as row (row.fid + ':' + row.id)}
          <article class={['cad-row-card', row.fid === last && 'is-located']}>
            <div class="cad-row-top">
              <div>
                <strong>
                  {row.id ? `${config.id}: ${display(row.id)}` : `Sem ${config.id} · FID ${row.fid}`}
                </strong>
                {#if row.id}
                  <small>FID {row.fid}</small>
                {/if}
              </div>
              <button type="button" class="cad-locate-btn" onclick={() => void zoom(row)}>
                {row.fid === last ? 'Localizado ✓' : 'Centralizar no QGIS'}
              </button>
            </div>

            {#if row.issues.length > 0}
              <ul class="cad-issues-list">
                {#each row.issues as issue, idx (idx)}
                  <li>{issue}</li>
                {/each}
              </ul>
            {/if}

            {#if last === row.fid && notice}
              <span class="cad-locate-status" role="status">{notice}</span>
            {/if}
          </article>
        {/each}

        {#if limit < shown.length}
          <button type="button" class="cad-btn secondary full" onclick={() => (limit += 40)}>
            Mostrar mais ({shown.length - limit} restantes)
          </button>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .cad-root {
    display: flex;
    flex-direction: column;
    gap: 10px;
    color: var(--ink-primary);
    font-size: 12px;
    user-select: text;
  }

  .qgis-conn-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card-strong);
  }

  .qgis-conn-bar.connected {
    border-color: rgba(60, 110, 89, 0.42);
  }

  .qgis-conn-info {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    flex: 1;
  }

  .qgis-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--ink-muted);
    flex-shrink: 0;
  }

  .qgis-conn-bar.connected .qgis-dot {
    background: var(--success);
    box-shadow: 0 0 0 3px rgba(60, 110, 89, 0.18);
  }

  .qgis-conn-info strong {
    display: block;
    font-size: 12px;
    line-height: 1.25;
  }

  .qgis-conn-info small {
    display: block;
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-top: 2px;
  }

  .qgis-conn-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .cad-section,
  .cad-config-card {
    margin: 0;
    padding: 11px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card);
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-width: 0;
  }

  .routine-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(128px, 1fr));
    gap: 6px;
  }

  .routine-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    text-align: left;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1.5px solid var(--border-subtle);
    background: var(--surface-card-strong);
    transition: border-color 0.16s ease, background 0.16s ease, transform 0.15s ease;
  }

  .routine-card:hover:not(:disabled) {
    border-color: var(--border-accent);
    transform: translateY(-1px);
  }

  .routine-card.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .routine-card strong {
    font-size: 11.5px;
    color: var(--ink-primary);
  }

  .routine-card.active strong {
    color: var(--accent);
  }

  .routine-card small {
    font-size: 9.5px;
    color: var(--ink-muted);
    line-height: 1.3;
  }

  .cad-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .cad-field > span,
  .field-row-head > span {
    font-size: 10.5px;
    font-weight: 650;
    color: var(--ink-secondary);
  }

  .field-row-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .inline-mini-btn {
    font-size: 10px;
    font-weight: 700;
    color: var(--accent);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    background: var(--accent-soft);
  }

  .crs-pill-row {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .crs-badge {
    font-size: 9.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: var(--surface-muted);
    color: var(--ink-secondary);
  }

  .fields-chip-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    max-height: 150px;
    overflow-y: auto;
    padding: 2px 0;
  }

  .field-chip {
    font-size: 10.5px;
    font-weight: 600;
    padding: 5px 9px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border-control);
    background: var(--surface-card-strong);
    color: var(--ink-secondary);
    transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
  }

  .field-chip.selected {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  .cad-two-cols {
    display: grid;
    grid-template-columns: 1.5fr 0.8fr;
    gap: 8px;
  }

  .cad-hint {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.48;
    color: var(--ink-secondary);
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: var(--surface-muted);
  }

  .id-drawer {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
  }

  .id-drawer summary {
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: var(--ink-secondary);
  }

  .id-drawer summary b {
    color: var(--accent);
  }

  .cad-submit-btn {
    width: 100%;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 4px 14px rgba(45, 78, 102, 0.2);
    transition: background 0.16s ease, transform 0.15s ease;
  }

  .cad-submit-btn:hover:not(:disabled) {
    background: var(--accent-hover);
    transform: translateY(-1px);
  }

  .cad-btn {
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    font-size: 11px;
    font-weight: 650;
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-primary);
    transition: border-color 0.16s ease, background 0.16s ease;
  }

  .cad-btn:hover:not(:disabled) {
    border-color: var(--accent);
  }

  .cad-btn.tint {
    background: var(--accent-soft);
    border-color: var(--border-accent);
    color: var(--accent);
  }

  .cad-btn.full {
    width: 100%;
    text-align: center;
  }

  .cad-results-header {
    padding: 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card-strong);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cad-results-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .cad-results-top h3 {
    margin: 3px 0 0;
    font-size: 15px;
    color: var(--ink-primary);
  }

  .cad-kpis {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 7px;
  }

  .cad-kpi {
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: var(--surface-card);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cad-kpi span {
    font-size: 9.5px;
    color: var(--ink-muted);
    text-transform: uppercase;
    font-weight: 700;
  }

  .cad-kpi strong {
    font-size: 13.5px;
    color: var(--ink-primary);
  }

  .cad-kpi strong.ok {
    color: var(--success);
  }

  .cad-kpi strong.warn {
    color: var(--danger);
  }

  .cad-results-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cad-ok-box {
    margin: 0;
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    background: rgba(60, 110, 89, 0.14);
    color: var(--success);
    font-size: 11.5px;
    font-weight: 600;
  }

  .cad-empty-box {
    margin: 0;
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    background: var(--danger-bg);
    color: var(--danger);
    font-size: 11.5px;
  }

  .cad-search-bar {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .cad-search-bar small {
    font-size: 10px;
    color: var(--ink-muted);
  }

  .cad-rows-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .cad-row-card {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-card);
    background: var(--surface-card);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cad-row-card.is-located {
    border-color: var(--success);
    box-shadow: 0 0 0 1px rgba(60, 110, 89, 0.25);
  }

  .cad-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .cad-row-top strong {
    display: block;
    font-size: 12px;
  }

  .cad-row-top small {
    font-size: 10px;
    color: var(--ink-muted);
  }

  .cad-locate-btn {
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    border: 1px solid var(--border-accent);
    color: var(--accent);
    font-size: 10.5px;
    font-weight: 700;
    white-space: nowrap;
  }

  .cad-locate-btn:hover {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .cad-issues-list {
    margin: 0;
    padding-left: 16px;
    font-size: 11px;
    color: var(--ink-secondary);
    line-height: 1.5;
  }

  .cad-locate-status {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--success);
  }
</style>
