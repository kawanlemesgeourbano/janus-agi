<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../../components/common/Modal.svelte';
  import Button from '../../components/common/Button.svelte';
  import { detectCityName, parseDivergencePages } from '../../models/import-model.mjs';
  import { parseGuidance, parameterTitles } from '../../models/guidance.mjs';
  import { findGuidanceNote, validProject } from '../../models/project-ui.mjs';
  import { categoryGroups } from '../../models/categories.mjs';
  import { normalize } from '../../models/model.mjs';
  import type { City, Guidance } from '../../app/config';
  import {
    activeCity,
    activeModal,
    catalog,
    chatOpen,
    clearGuidanceCache,
    configureAppShortcuts,
    getGuidanceForCity,
    notify,
    prefs,
    projectEditorMode,
    reactMascot,
    setMascotActivity,
    updatePrefs
  } from '../../app/state';
  import { resetProjectFilters, setPdfBusy } from '../../app/navigation';
  import { Sound } from '../avatar/sound';

  type DraftItem = { category: string; text: string; page?: number; include: boolean };

  let open = $derived($activeModal === 'project-editor');
  let modalStep = $state<'form' | 'shortcuts'>('form');
  let editingId = $state<string | null>(null);
  let cityName = $state('');
  let projectSource = $state('Cadastro manual');
  let draftItems = $state<DraftItem[]>([]);
  let draftGuidance = $state<Guidance>({ parameters: [], notes: {} });
  let draftDocumentText = $state('');
  let draftPages = $state<string[]>([]);
  let pdfBusy = $state(false);
  let pdfFailed = $state(false);
  let readProgress = $state('');
  let importError = $state('');
  let fileInput: HTMLInputElement | undefined = $state();
  let quickShortcutMode = $state<'default' | 'custom'>('default');
  let selectedShortcutCategories = $state<string[]>([]);
  let wasOpen = false;

  let noteCategories = $derived([
    ...new Set(draftItems.filter((i) => i.include).map((i) => i.category.trim()).filter(Boolean))
  ]);

  function toggleQuickShortcutCategory(cat: string) {
    if (selectedShortcutCategories.includes(cat)) {
      selectedShortcutCategories = selectedShortcutCategories.filter((c) => c !== cat);
    } else if (selectedShortcutCategories.length < 10) {
      selectedShortcutCategories = [...selectedShortcutCategories, cat];
    }
    Sound.play('toggle');
  }

  $effect(() => {
    const isOpen = open;
    if (isOpen && !wasOpen) {
      wasOpen = true;
      untrack(() => {
        modalStep = 'form';
        const edit = $projectEditorMode.edit && $catalog.length > 0;
        const current = edit ? $activeCity : null;
        editingId = current?.id || null;
        cityName = current?.name || '';
        projectSource = current?.source || 'Cadastro manual';
        draftItems = current ? current.items.map((i) => ({ ...i, include: true })) : [];
        draftGuidance = structuredClone(
          current
            ? getGuidanceForCity(current)
            : { parameters: parameterTitles.map((title: string) => ({ title, text: '' })), notes: {} }
        );
        draftDocumentText = current?.documentText || '';
        draftPages = [];
        pdfFailed = false;
        readProgress = '';
        importError = '';
        quickShortcutMode = 'default';
        selectedShortcutCategories = [];
        if (fileInput) fileInput.value = '';
      });
    } else if (!isOpen) {
      wasOpen = false;
    }
  });

  function closeModal() {
    if (!pdfBusy) {
      modalStep = 'form';
      activeModal.set(null);
    }
  }

  async function handlePdfChange(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    pdfBusy = true;
    setPdfBusy(true);
    pdfFailed = false;
    importError = '';
    readProgress = 'Lendo o PDF…';
    setMascotActivity('scanning', 'scan');

    try {
      const { readPdfDocument } = await import('../../models/pdf');
      const { pages, title: pdfTitle } = await readPdfDocument(file);
      draftPages = pages;
      projectSource = file.name;
      const detectedCity = detectCityName(pages, file.name, pdfTitle);
      if (detectedCity) {
        cityName = detectedCity;
      }
      draftItems = (parseDivergencePages(pages) as Omit<DraftItem, 'include'>[]).map((i) => ({ ...i, include: true }));
      draftGuidance = parseGuidance(pages) as Guidance;
      draftDocumentText = pages.join('\n\n').slice(0, 500000);
      quickShortcutMode = 'default';
      selectedShortcutCategories = [
        ...new Set(draftItems.map((i) => i.category.trim()).filter(Boolean))
      ].slice(0, 10);
      readProgress = `${pages.length} página(s) lida(s).`;
      if (!draftItems.length) {
        importError =
          'Não reconheci divergências numeradas. Consulte o texto extraído e adicione manualmente.';
      } else {
        reactMascot('proud', 'proud');
      }
    } catch (err) {
      pdfFailed = true;
      draftItems = [];
      draftPages = [];
      draftDocumentText = '';
      importError = (err as Error).message;
      readProgress = 'Importação não concluída.';
      reactMascot('glitch', 'glitch');
    } finally {
      pdfBusy = false;
      setPdfBusy(false);
      setMascotActivity($chatOpen ? 'listening' : 'idle');
    }
  }

  function resetManual() {
    if (pdfBusy) return;
    pdfFailed = false;
    draftPages = [];
    draftDocumentText = '';
    draftItems = [];
    projectSource = 'Cadastro manual';
    draftGuidance = { parameters: parameterTitles.map((title: string) => ({ title, text: '' })), notes: {} };
    quickShortcutMode = 'default';
    selectedShortcutCategories = [];
    importError = '';
    readProgress = 'Cadastro manual selecionado.';
    if (fileInput) fileInput.value = '';
  }

  function addTextRow() {
    if (draftItems.length >= 500) return;
    draftItems = [...draftItems, { category: '', text: '', include: true }];
  }

  function addParameterRow() {
    if (draftGuidance.parameters.length >= 100) return;
    draftGuidance = {
      ...draftGuidance,
      parameters: [...draftGuidance.parameters, { title: 'Novo parâmetro', text: '' }]
    };
  }

  function removeParameterRow(index: number) {
    draftGuidance = {
      ...draftGuidance,
      parameters: draftGuidance.parameters.filter((_, i) => i !== index)
    };
  }

  function validateForm(): boolean {
    importError = '';
    const name = cityName.trim();
    const included = draftItems.filter((i) => i.include);

    if (!name) {
      importError = 'Informe o nome do projeto.';
      return false;
    }
    if ($catalog.some((c) => c.id !== editingId && c.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      importError = 'Já existe um projeto com este nome.';
      return false;
    }
    if (draftGuidance.parameters.some((p) => p.text.trim() && !p.title.trim())) {
      importError = 'Informe um título para cada parâmetro preenchido.';
      return false;
    }
    if (pdfFailed) {
      importError = 'Escolha outro PDF ou selecione cadastro manual.';
      return false;
    }
    if (included.some((i) => !i.category.trim() || !i.text.trim())) {
      importError = 'Preencha categoria e descrição dos textos incluídos.';
      return false;
    }
    if (draftPages.length && !included.length) {
      importError = 'Inclua ao menos uma divergência antes de salvar.';
      return false;
    }
    if (!editingId && $prefs.customCities.length >= 50) {
      importError = 'Limite de 50 projetos pessoais atingido.';
      return false;
    }
    return true;
  }

  function handleSaveClick() {
    if (pdfBusy || !validateForm()) return;
    if (noteCategories.length > 0) {
      if (!selectedShortcutCategories.length) {
        selectedShortcutCategories = noteCategories.slice(0, 10);
      }
      modalStep = 'shortcuts';
      Sound.play('navigate');
      return;
    }
    void finalizeProjectSave('default');
  }

  async function finalizeProjectSave(mode: 'default' | 'custom') {
    if (pdfBusy) return;
    const name = cityName.trim();
    const included = draftItems.filter((i) => i.include);

    let orderedIncluded = included;
    if (mode === 'custom' && selectedShortcutCategories.length > 0) {
      const validSet = new Set(noteCategories);
      const priority = selectedShortcutCategories.filter((c) => validSet.has(c)).slice(0, 10);
      const prioritySet = new Set(priority);
      const prioritized: DraftItem[] = [];
      for (const cat of priority) {
        prioritized.push(...included.filter((i) => i.category.trim() === cat));
      }
      const rest = included.filter((i) => !prioritySet.has(i.category.trim()));
      orderedIncluded = [...prioritized, ...rest];
    }

    const plainGuidance = $state.snapshot(draftGuidance);
    const id =
      editingId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    const entry: City = {
      id,
      name,
      source: projectSource.trim() || 'Cadastro manual',
      items: orderedIncluded.map((i, idx) => ({
        key: 'custom-' + idx,
        category: i.category.trim(),
        text: i.text.trim()
      })),
      documentText: draftDocumentText,
      guidance: structuredClone(plainGuidance)
    };

    if (!validProject(entry)) {
      importError = 'Revise os dados: algum campo excede os limites do projeto.';
      modalStep = 'form';
      return;
    }

    clearGuidanceCache(entry.id);
    catalog.update((list) => {
      const idx = list.findIndex((c) => c.id === entry.id);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = entry;
        return copy;
      }
      return [...list, entry];
    });

    updatePrefs((p) => {
      p.customCities = [...p.customCities.filter((c) => c.id !== entry.id), entry];
      p.city = entry.id;
      if (mode === 'custom') {
        delete p.bindings[entry.id];
      }
    });

    resetProjectFilters();
    await configureAppShortcuts();
    modalStep = 'form';
    activeModal.set(null);
    reactMascot('proud', 'proud');
    notify(`${name}: projeto ${editingId ? 'atualizado' : 'salvo'} com ${categoryGroups(entry.items).length} divergências.`);
  }
</script>

<Modal
  {open}
  id="city-editor"
  eyebrow={modalStep === 'shortcuts' ? 'ATALHOS RÁPIDOS (1 A 0)' : editingId ? 'EDITAR PROJETO' : 'NOVO PROJETO'}
  title={modalStep === 'shortcuts' ? 'Atalhos rápidos (1 a 0)' : editingId ? 'Editar projeto' : 'Adicionar projeto'}
  closeLabel="Fechar cadastro de projeto"
  canDismiss={!pdfBusy}
  maxWidth="480px"
  onclose={closeModal}
>
  {#if modalStep === 'form'}
    <label class="field-label" style="margin-top:0;" for="city-pdf">ARQUIVO DE DIVERGÊNCIAS (PDF)</label>
    <input
      bind:this={fileInput}
      id="city-pdf"
      type="file"
      accept="application/pdf,.pdf"
      disabled={pdfBusy}
      onchange={(e) => void handlePdfChange(e)}
    />

    {#if readProgress}
      <p class="small" role="status" style="color:var(--success);font-weight:600;">{readProgress}</p>
    {/if}

    <label class="field-label" for="city-name">NOME DO PROJETO</label>
    <input id="city-name" maxlength="100" placeholder="Ex.: Juazeiro do Norte - CE" bind:value={cityName} />

    <label class="field-label" for="project-source">DOCUMENTO DE REFERÊNCIA</label>
    <input id="project-source" maxlength="200" bind:value={projectSource} />

    {#if draftDocumentText}
      <details class="editor-guidance">
        <summary>Texto extraído</summary>
        <pre style="margin-top:8px;">{draftDocumentText}</pre>
      </details>
    {/if}

    <p class="small">{draftItems.length} texto(s) carregado(s).</p>

    <div style="max-height:220px;overflow-y:auto;">
      {#each draftItems as item, index (index)}
        <div class="draft-row">
          <label style="font-size:10.5px;display:flex;align-items:center;gap:6px;">
            <input type="checkbox" bind:checked={item.include} />
            Texto {index + 1}{item.page ? ` · pág. ${item.page}` : ''}
          </label>
          <input
            maxlength="120"
            placeholder="Categoria"
            aria-label={`Categoria do texto ${index + 1}`}
            bind:value={item.category}
          />
          <textarea
            rows="2"
            maxlength="4000"
            aria-label={`Descrição do texto ${index + 1}`}
            bind:value={item.text}
          ></textarea>
        </div>
      {/each}
    </div>

    <div class="position-buttons">
      <Button variant="secondary" disabled={pdfBusy} onclick={addTextRow}>+ Adicionar texto</Button>
      <Button variant="secondary" disabled={pdfBusy} onclick={resetManual}>Começar sem PDF</Button>
    </div>

    <details class="editor-guidance">
      <summary>Parâmetros ({draftGuidance.parameters.length})</summary>
      {#each draftGuidance.parameters as section, index (index)}
        <div class="editor-parameter">
          <input
            maxlength="200"
            aria-label={`Título do parâmetro ${index + 1}`}
            bind:value={section.title}
          />
          <textarea
            rows="4"
            maxlength="50000"
            aria-label={`Conteúdo do parâmetro ${index + 1}`}
            bind:value={section.text}
          ></textarea>
          <Button variant="ghost" style="align-self:flex-start;color:var(--danger);" onclick={() => removeParameterRow(index)}>
            Remover parâmetro
          </Button>
        </div>
      {/each}
      <Button variant="ghost" style="margin-top:6px;" onclick={addParameterRow}>+ Adicionar parâmetro</Button>
    </details>

    <details class="editor-guidance">
      <summary>Orientações das divergências ({noteCategories.length})</summary>
      {#if !noteCategories.length}
        <p class="small">Cadastre as divergências para editar as orientações.</p>
      {:else}
        {#each noteCategories as name (name)}
          <label class="field-label" style="text-transform:none;letter-spacing:0;font-size:11px;">
            {name}
            <textarea
              rows="3"
              maxlength="20000"
              placeholder="Orientações desta divergência"
              value={findGuidanceNote(draftGuidance.notes, name) || ''}
              oninput={(e) => {
                draftGuidance.notes[normalize(name)] = (e.currentTarget as HTMLTextAreaElement).value;
              }}
            ></textarea>
          </label>
        {/each}
      {/if}
    </details>

    {#if importError}
      <p class="error" role="alert">{importError}</p>
    {/if}

    <div style="margin-top:14px;">
      <Button variant="primary" disabled={pdfBusy} onclick={handleSaveClick}>
        Salvar
      </Button>
    </div>
  {:else}
    <div class="shortcuts-step animate-fade-up">
      <p class="shortcuts-intro">
        Escolha até <strong>10 divergências</strong> para os atalhos rápidos (1 a 9 e 0) ou deixe o padrão automático.
      </p>

      <div class="quick-mode-tabs">
        <button
          type="button"
          class={[quickShortcutMode === 'default' && 'active']}
          onclick={() => {
            quickShortcutMode = 'default';
          }}
        >
          Padrão (10 primeiras)
        </button>
        <button
          type="button"
          class={[quickShortcutMode === 'custom' && 'active']}
          onclick={() => {
            quickShortcutMode = 'custom';
          }}
        >
          Escolher ({selectedShortcutCategories.length}/10)
        </button>
      </div>

      {#if quickShortcutMode === 'default'}
        <div class="quick-shortcuts-preview">
          {#each noteCategories.slice(0, 10) as cat, idx (cat)}
            <div class="quick-shortcut-preview-row">
              <kbd class="quick-shortcut-key">{idx === 9 ? '0' : idx + 1}</kbd>
              <span class="quick-shortcut-name">{cat}</span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="quick-shortcuts-list">
          {#each noteCategories as cat (cat)}
            <label class={['quick-shortcut-item', selectedShortcutCategories.includes(cat) && 'selected']}>
              <input
                type="checkbox"
                checked={selectedShortcutCategories.includes(cat)}
                disabled={!selectedShortcutCategories.includes(cat) && selectedShortcutCategories.length >= 10}
                onchange={() => toggleQuickShortcutCategory(cat)}
              />
              <span class="quick-shortcut-name">{cat}</span>
              {#if selectedShortcutCategories.includes(cat)}
                <kbd class="quick-shortcut-key">
                  {selectedShortcutCategories.indexOf(cat) === 9 ? '0' : selectedShortcutCategories.indexOf(cat) + 1}
                </kbd>
              {/if}
            </label>
          {/each}
        </div>
      {/if}

      <div class="shortcuts-actions">
        <Button variant="secondary" style="width:auto;" onclick={() => (modalStep = 'form')}>
          ← Voltar
        </Button>
        <Button variant="primary" onclick={() => void finalizeProjectSave(quickShortcutMode)}>
          {quickShortcutMode === 'default' ? 'Usar padrão e concluir' : 'Salvar atalhos e concluir'}
        </Button>
      </div>
    </div>
  {/if}
</Modal>

<style>
  .shortcuts-step {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .shortcuts-intro {
    margin: 0;
    font-size: 11.5px;
    color: var(--ink-secondary);
    line-height: 1.5;
  }

  .quick-mode-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
    background: var(--surface-muted);
    padding: 3px;
    border-radius: var(--radius-sm);
  }

  .quick-mode-tabs button {
    font-size: 11px;
    font-weight: 600;
    padding: 7px 10px;
    border-radius: var(--radius-xs);
    color: var(--ink-muted);
    transition: background 0.18s ease, color 0.18s ease;
  }

  .quick-mode-tabs button.active {
    background: var(--surface-card-strong);
    color: var(--accent);
    box-shadow: 0 1px 3px rgba(10, 22, 32, 0.08);
  }

  .quick-shortcuts-list,
  .quick-shortcuts-preview {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 260px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .quick-shortcut-preview-row {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
    font-size: 11.5px;
  }

  .quick-shortcut-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
    font-size: 11.5px;
    cursor: pointer;
    transition: border-color 0.18s ease, background 0.18s ease;
  }

  .quick-shortcut-item.selected {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .quick-shortcut-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .quick-shortcut-key {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    background: var(--accent);
    color: var(--accent-ink);
  }

  .shortcuts-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
  }
</style>
