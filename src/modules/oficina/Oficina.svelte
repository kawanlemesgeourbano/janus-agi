<script lang="ts">
  import Activities from './Activities.svelte';
  import {
    activeCity,
    authUser,
    filledParameters,
    getCategoryNote,
    getGroupShortcut,
    groups,
    notify,
    prefs,
    reactMascot,
    systemName
  } from '../../app/state';
  import { APP_VERSION, SECTORS } from '../../app/config';
  import { projectLabel } from '../../models/project-ui.mjs';
  import { shortcutText } from '../../models/import-model.mjs';
  import { tauriService } from '../../services/tauri';
  import { showPage } from '../../app/navigation';
  import { audit, batches } from './check.mjs';
  import {
    buildDivergencesPdf,
    buildProjectPanoramaPdf,
    downloadPdfBytes
  } from './pdf-generator.mjs';
  import {
    clearProjectPanoramaHistory,
    loadProjectPanoramaHistory,
    panoramaTick,
    recordProjectPanoramaRun
  } from './panorama-store';

  let tab = $state<'check' | 'panorama'>('check');
  let mode = $state('activities');
  let busy = $state(false);
  let msg = $state('');
  let filename = $state('');
  let report = $state.raw<ReturnType<typeof audit>>();
  let part = $state(0);
  let limit = $state(30);
  let csv = $state<HTMLInputElement>();

  const chunks = $derived(batches(report?.codes ?? []));

  let panoramaHistory = $derived.by(() => {
    void $panoramaTick;
    return loadProjectPanoramaHistory($activeCity.id);
  });

  let configuredRulesCount = $derived.by(() => {
    void $activeCity.id;
    void tab;
    if (typeof localStorage === 'undefined') return 0;
    try {
      const saved = JSON.parse(localStorage.getItem('janus.check.v1.' + $activeCity.id) || 'null');
      if (saved && Array.isArray(saved.rules)) {
        return saved.rules.filter((r: { values?: string[] }) => r.values?.some(Boolean)).length;
      }
    } catch {
      /* ignore */
    }
    return 0;
  });

  let totalAuditedRecords = $derived(
    panoramaHistory.reduce((sum, r) => sum + (r.totalRecords || 0), 0)
  );
  let totalAffectedRecords = $derived(
    panoramaHistory.reduce((sum, r) => sum + (r.affectedRecords || 0), 0)
  );
  let totalPanoramaIssues = $derived(
    panoramaHistory.reduce((sum, r) => sum + (r.totalIssues || 0), 0)
  );

  function slugifyProject(name: string): string {
    return (
      projectLabel(name || 'Projeto')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'Projeto'
    );
  }

  function operatorContext() {
    const userName = ($prefs.name || $authUser?.displayName || $systemName || 'Operador Local').trim();
    const sectorId = $authUser?.adminSector || $prefs.sector || 'producao';
    const sectorLabel = SECTORS.find((s) => s.id === sectorId)?.label ?? 'Produção';
    return { userName, sectorLabel };
  }

  function collectShortcutLabels(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const g of $groups) {
      const raw = getGroupShortcut(g.name);
      map[g.name] = raw ? shortcutText(raw) : '';
    }
    return map;
  }

  function collectCategoryNotes(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const g of $groups) {
      map[g.name] = getCategoryNote(g.name);
    }
    return map;
  }

  function handleExportDivergencesPdf() {
    try {
      const { userName, sectorLabel } = operatorContext();
      const bytes = buildDivergencesPdf({
        city: $activeCity,
        groups: $groups,
        shortcuts: collectShortcutLabels(),
        notes: collectCategoryNotes(),
        userName,
        sectorLabel,
        appVersion: APP_VERSION
      });
      const file = `Janus-Divergencias-${slugifyProject($activeCity.name)}.pdf`;
      downloadPdfBytes(bytes, file);
      msg = `PDF de divergências gerado: ${file}`;
      notify(`PDF gerado: ${file}`);
      reactMascot('proud', 'save');
    } catch (e) {
      msg = `Não foi possível gerar o PDF: ${String(e)}`;
      notify('Falha ao gerar o PDF de divergências.', true);
    }
  }

  function handleExportPanoramaPdf() {
    try {
      const { userName, sectorLabel } = operatorContext();
      const bytes = buildProjectPanoramaPdf({
        city: $activeCity,
        groups: $groups,
        shortcuts: collectShortcutLabels(),
        filledParameters: $filledParameters,
        rulesCount: configuredRulesCount,
        history: panoramaHistory,
        userName,
        sectorLabel,
        appVersion: APP_VERSION
      });
      const file = `Janus-Panorama-${slugifyProject($activeCity.name)}.pdf`;
      downloadPdfBytes(bytes, file);
      msg = `Panorama do projeto gerado: ${file}`;
      notify(`Panorama PDF gerado: ${file}`);
      reactMascot('celebrate', 'save');
    } catch (e) {
      msg = `Não foi possível gerar o Panorama PDF: ${String(e)}`;
      notify('Falha ao gerar o Panorama do projeto.', true);
    }
  }

  async function loadLegacyCsv(input: HTMLInputElement) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    busy = true;
    msg = '';
    try {
      report = undefined;
      part = 0;
      filename = f.name;
      limit = 30;
      if (f.size > 15 * 1024 * 1024) throw Error('Divida o arquivo em partes menores (máx. 15 MB).');
      const bytes = await f.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes);
      }
      const audited = audit(text);
      report = audited;

      const typeCounts = new Map<string, number>();
      const samples: { code: string; detail: string }[] = [];
      for (const iss of audited.issues) {
        for (const err of iss.errors) {
          typeCounts.set(err, (typeCounts.get(err) || 0) + 1);
          if (samples.length < 15) {
            samples.push({
              code: iss.code || `Linha ${iss.line}`,
              detail: err
            });
          }
        }
      }
      recordProjectPanoramaRun($activeCity.id, {
        kind: 'check-basic',
        label: 'Check · Áreas e pisos',
        sourceName: f.name,
        totalRecords: audited.total || 0,
        affectedRecords: audited.issues.length,
        totalIssues: audited.issues.reduce((acc, i) => acc + i.errors.length, 0),
        topIssueTypes: [...typeCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([label, count]) => ({ label, count })),
        sampleFindings: samples
      });
    } catch (e) {
      msg = String(e);
    } finally {
      busy = false;
    }
  }

  async function copyCodes() {
    const text = chunks[part];
    if (!text) return;
    try {
      await (tauriService.isNative ? tauriService.copyText(text) : navigator.clipboard.writeText(text));
      msg = chunks.length > 1 ? `Parte ${part + 1} copiada.` : 'Códigos copiados.';
    } catch {
      msg = 'Falha ao copiar. Selecione os códigos na lista.';
    }
  }

  function formatDateTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
</script>

<div class="desk">
  <div class="top-nav-row">
    <div class="bar">
      <button type="button" onclick={() => showPage('divergences')}>← Voltar</button>
      <button
        type="button"
        class={{ chosen: tab === 'check' }}
        onclick={() => {
          tab = 'check';
          msg = '';
        }}
      >
        Conferência
      </button>
      <button
        type="button"
        class={{ chosen: tab === 'panorama' }}
        onclick={() => {
          tab = 'panorama';
          msg = '';
        }}
      >
        Panorama & PDFs
      </button>
    </div>
    <button
      type="button"
      class="ajuda-shortcut-btn"
      title="Consultar dúvidas e exemplos práticos"
      onclick={() => showPage('ajuda')}
    >
      Dúvidas → Ajuda
    </button>
  </div>

  <!-- Instant PDF Actions Strip available anywhere inside Janus Check -->
  <div class="pdf-quick-strip" aria-label="Exportação de relatórios PDF do projeto">
    <div class="pdf-strip-info">
      <strong>{projectLabel($activeCity.name) || 'Janus Check'}</strong>
      <span>{$groups.length} categorias · {panoramaHistory.length} conferência(s) registrada(s)</span>
    </div>
    <div class="pdf-strip-btns">
      <button type="button" class="pdf-btn" onclick={handleExportDivergencesPdf}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
        </svg>
        <span>PDF Divergências</span>
      </button>
      <button type="button" class="pdf-btn primary-pdf" onclick={handleExportPanoramaPdf}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
        <span>Panorama do Projeto (PDF)</span>
      </button>
    </div>
  </div>

  <div class="scroll">
    {#if tab === 'check'}
      <label class="field-label" style="margin-top:2px;" for="check-mode-select">MODO DE CONFERÊNCIA</label>
      <select id="check-mode-select" aria-label="Modo de conferência" bind:value={mode}>
        <option value="activities">Atividades extras</option>
        <option value="cross">Conferência cruzada</option>
        <option value="descriptions">Descrições de divergências</option>
        <option value="legacy">Conferência básica de áreas e pisos</option>
      </select>

      {#if mode !== 'legacy'}
        {#key $activeCity.id + mode}
          <Activities {mode} />
        {/key}
      {:else}
        <p>CSV local de até 15 MB. O arquivo original fica intacto e o resultado alimenta o Panorama do projeto.</p>
        <button class="chosen" disabled={busy} onclick={() => csv?.click()}>Abrir CSV</button>
        <input hidden type="file" accept=".csv,.tsv" bind:this={csv} onchange={(e) => void loadLegacyCsv(e.currentTarget)} />
        {#if filename}<small>{filename}</small>{/if}
      {/if}

      {#if msg || busy}
        <p role="status" class="status-line">{busy ? 'Lendo dados locais…' : msg}</p>
      {/if}

      {#if mode === 'legacy' && report}
        <article>
          <strong>{report.issues.length} de {report.total} linhas para revisar</strong>
          <p>{report.codes.length} códigos únicos · {report.identifier}</p>
          {#if chunks.length > 1}
            <select aria-label="Parte para copiar" bind:value={part}>
              {#each chunks as _, i}
                <option value={i}>Parte {i + 1} de {chunks.length}</option>
              {/each}
            </select>
          {/if}
          <button class="chosen" disabled={!report.codes.length} onclick={copyCodes}>
            {chunks.length > 1 ? 'Copiar códigos desta parte' : 'Copiar somente códigos'}
          </button>
          <small>Regras aplicáveis · {report.checks.join(' · ')}</small>
          <small>Linhas sem código confiável ficam apenas no relatório. Confira as regras específicas da prefeitura separadamente.</small>
        </article>
        {#each report.issues.slice(0, limit) as item}
          <article>
            <strong>{item.code || 'Sem código confiável'}</strong> · linha {item.line}
            {#each item.errors as error}
              <p>{error}</p>
            {/each}
          </article>
        {/each}
        {#if report.issues.length > limit}
          <button onclick={() => (limit += 30)}>Ver mais</button>
        {/if}
      {/if}
    {:else}
      <section class="panorama-panel">
        <div class="panorama-hero">
          <div>
            <span class="eyebrow">MODELO EXECUTIVO CONSOLIDADO</span>
            <h3>Panorama do Projeto — {projectLabel($activeCity.name) || 'Projeto Local'}</h3>
            <p>
              Reúne em um único relatório PDF as divergências atuais, parâmetros, regras configuradas e todo o histórico
              de auditorias, erros e inconsistências verificados no Janus Check e no Cadastro QGIS.
            </p>
          </div>
        </div>

        <div class="panorama-kpis">
          <div class="kpi-box">
            <span>Divergências</span>
            <strong>{$groups.length}</strong>
            <small>{$activeCity.items.length} textos ativos</small>
          </div>
          <div class="kpi-box">
            <span>Conferências</span>
            <strong>{panoramaHistory.length}</strong>
            <small>{configuredRulesCount} regras no Check</small>
          </div>
          <div class="kpi-box">
            <span>Avaliados</span>
            <strong>{totalAuditedRecords.toLocaleString('pt-BR')}</strong>
            <small>{totalAffectedRecords.toLocaleString('pt-BR')} p/ revisar</small>
          </div>
          <div class="kpi-box">
            <span>Erros / Alertas</span>
            <strong class={{ warn: totalPanoramaIssues > 0 }}>{totalPanoramaIssues.toLocaleString('pt-BR')}</strong>
            <small>acumulados</small>
          </div>
        </div>

        <div class="panorama-export-cards">
          <article class="export-card">
            <div>
              <strong>Catálogo de Divergências Atuais (PDF)</strong>
              <p>Gera um PDF limpo e numerado com todas as categorias, textos de divergência, atalhos configurados e orientações do projeto.</p>
            </div>
            <button type="button" onclick={handleExportDivergencesPdf}>
              Baixar PDF de Divergências
            </button>
          </article>

          <article class="export-card featured">
            <div>
              <strong>Relatório Panorama do Projeto (PDF)</strong>
              <p>Gera o dossiê completo do projeto com KPIs, histórico de conferências CSV/QGIS, ranking de erros, amostras de CCIs, regras e divergências.</p>
            </div>
            <button type="button" class="chosen" onclick={handleExportPanoramaPdf}>
              Baixar Panorama Completo (PDF)
            </button>
          </article>
        </div>

        {#if msg}
          <p role="status" class="status-line">{msg}</p>
        {/if}

        <div class="history-header">
          <strong>Conferências registradas neste projeto ({panoramaHistory.length})</strong>
          {#if panoramaHistory.length > 0}
            <button
              type="button"
              class="clear-hist-btn"
              onclick={() => {
                clearProjectPanoramaHistory($activeCity.id);
                msg = 'Histórico de conferências do projeto limpo.';
              }}
            >
              Limpar histórico
            </button>
          {/if}
        </div>

        {#if !panoramaHistory.length}
          <article class="empty-history">
            <strong>Nenhuma auditoria executada ainda</strong>
            <p>
              Você já pode gerar o PDF do <b>Panorama do Projeto</b> com o modelo estruturado (incluindo divergências,
              regras e parâmetros). Conforme executar conferências de CSV ou auditorias QGIS, elas serão incorporadas automaticamente.
            </p>
          </article>
        {:else}
          {#each panoramaHistory as run (run.id)}
            <article class="run-card">
              <div class="run-top">
                <strong>{run.label}</strong>
                <span>{formatDateTime(run.timestamp)}</span>
              </div>
              <small>{run.sourceName}</small>
              <div class="run-metrics">
                <span>Avaliados: <b>{run.totalRecords.toLocaleString('pt-BR')}</b></span>
                <span>Para revisar: <b>{run.affectedRecords.toLocaleString('pt-BR')}</b></span>
                <span>Inconsistências: <b>{run.totalIssues.toLocaleString('pt-BR')}</b></span>
              </div>
            </article>
          {/each}
        {/if}
      </section>
    {/if}
  </div>
</div>

<style>
  .desk {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    gap: 8px;
    padding-top: 8px;
    font-size: 12px;
    color: var(--ink-primary);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .top-nav-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }

  .bar {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .ajuda-shortcut-btn {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    border-color: rgba(45, 98, 136, 0.3);
  }

  .pdf-quick-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--surface-card-strong);
    border: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .pdf-strip-info {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .pdf-strip-info strong {
    font-size: 12.5px;
    color: var(--ink-primary);
  }

  .pdf-strip-info span {
    font-size: 10.5px;
    color: var(--ink-muted);
  }

  .pdf-strip-btns {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .pdf-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 700;
    padding: 6px 10px;
  }

  .pdf-btn.primary-pdf {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }

  .pdf-btn.primary-pdf:hover {
    filter: brightness(1.06);
  }

  .scroll {
    overflow: auto;
    min-height: 0;
    user-select: text;
    padding: 0 4px 12px 0;
  }

  p,
  small {
    margin: 5px 0 8px;
  }

  small {
    display: block;
    color: var(--ink-secondary);
    font-size: 11px;
  }

  button,
  select {
    border-radius: 8px;
    background: var(--surface-control);
    color: inherit;
    border: 1px solid var(--border-subtle);
    padding: 6px 10px;
    font: inherit;
    cursor: pointer;
    transition: border-color 0.16s ease, background 0.16s ease;
  }

  button:hover:not(:disabled) {
    border-color: var(--accent);
  }

  button.chosen {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
    font-weight: 700;
  }

  button:disabled {
    opacity: 0.55;
    cursor: default;
  }

  select {
    width: 100%;
    margin-bottom: 8px;
    background: var(--surface-input);
  }

  article {
    border: 1px solid var(--border-subtle);
    border-radius: 10px;
    background: var(--surface-card);
    padding: 10px 11px;
    margin-bottom: 7px;
    color: inherit;
  }

  .status-line {
    font-size: 11px;
    font-weight: 600;
    color: var(--accent);
  }

  .panorama-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .panorama-hero {
    padding: 11px 12px;
    border-radius: 10px;
    background: linear-gradient(135deg, var(--accent-soft) 0%, var(--surface-card) 85%);
    border: 1px solid rgba(45, 98, 136, 0.28);
  }

  .eyebrow {
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--accent);
  }

  .panorama-hero h3 {
    margin: 2px 0 4px;
    font-size: 13.5px;
    color: var(--ink-primary);
  }

  .panorama-hero p {
    margin: 0;
    font-size: 11px;
    color: var(--ink-secondary);
  }

  .panorama-kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .kpi-box {
    padding: 9px 10px;
    border-radius: 9px;
    background: var(--surface-card);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .kpi-box span {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .kpi-box strong {
    font-size: 16px;
    font-weight: 800;
    color: var(--ink-primary);
  }

  .kpi-box strong.warn {
    color: var(--danger);
  }

  .kpi-box small {
    margin: 0;
    font-size: 10px;
  }

  .panorama-export-cards {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .export-card {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .export-card.featured {
    border-color: rgba(45, 98, 136, 0.42);
    background: var(--surface-card-strong);
  }

  .export-card p {
    margin: 3px 0 0;
    font-size: 11px;
    color: var(--ink-secondary);
  }

  .history-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 2px;
  }

  .history-header strong {
    font-size: 11.5px;
  }

  .clear-hist-btn {
    padding: 3px 8px;
    font-size: 10.5px;
    color: var(--danger);
    border-color: rgba(200, 48, 35, 0.35);
  }

  .run-card {
    margin: 0;
  }

  .run-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11.5px;
  }

  .run-top span {
    font-size: 10px;
    color: var(--ink-muted);
  }

  .run-metrics {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 10.8px;
    color: var(--ink-secondary);
    margin-top: 4px;
  }
</style>
