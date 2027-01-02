<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../../components/common/Modal.svelte';
  import Button from '../../components/common/Button.svelte';
  import { detectCityName, parseDivergencePages } from '../../models/import-model.mjs';
  import { parseGuidance, parameterTitles } from '../../models/guidance.mjs';
  import { findGuidanceNote, validProject } from '../../models/project-ui.mjs';
  import { categoryGroups } from '../../models/categories.mjs';
  import { normalize } from '../../models/model.mjs';
  import {
    QUICK_SHORTCUT_KEYS,
    applyQuickSlotsToBindings,
    assignQuickSlot,
    buildQuickSlotsFromBindings,
    computeDraftNumbering,
    extractOrderedCategories,
    moveArrayItem,
    moveCategoryInItems
  } from '../../models/divergence-order.mjs';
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

  type DraftItem = { uid: string; category: string; text: string; page?: number; include: boolean };

  let uidCounter = 0;
  function makeUid() {
    uidCounter += 1;
    return `draft-${Date.now()}-${uidCounter}`;
  }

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
  let quickSlots = $state<Record<string, string>>(
    Object.fromEntries(QUICK_SHORTCUT_KEYS.map((k: string) => [k, '']))
  );

  // Drag state for category pills and item rows
  let dragCatIdx = $state<number | null>(null);
  let dragOverCatIdx = $state<number | null>(null);
  let dragRowIdx = $state<number | null>(null);
  let dragOverRowIdx = $state<number | null>(null);

  let wasOpen = false;

  let noteCategories = $derived(extractOrderedCategories(draftItems, true) as string[]);
  let draftNumbers = $derived(
    computeDraftNumbering(draftItems) as { categoryNumber: number; itemNumber: number; code: string }[]
  );
  let prefixLabel = $derived($prefs.prefix === 'Alt+Shift' ? 'Alt + Shift' : 'Ctrl + Shift');
  let assignedSlotCount = $derived(
    QUICK_SHORTCUT_KEYS.filter((k: string) => Boolean(quickSlots[k] && noteCategories.includes(quickSlots[k]))).length
  );

  function fillDefaultQuickSlots(cats: string[]) {
    const next: Record<string, string> = Object.fromEntries(
      QUICK_SHORTCUT_KEYS.map((k: string) => [k, ''])
    );
    cats.slice(0, 10).forEach((cat, idx) => {
      next[QUICK_SHORTCUT_KEYS[idx]] = cat;
    });
    quickSlots = next;
  }

  function clearAllQuickSlots() {
    quickSlots = Object.fromEntries(QUICK_SHORTCUT_KEYS.map((k: string) => [k, '']));
    Sound.play('toggle');
  }

  function handleSlotSelect(slotKey: string, categoryName: string) {
    quickSlots = assignQuickSlot(quickSlots, slotKey, categoryName) as Record<string, string>;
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
        draftItems = current
          ? current.items.map((i) => ({ uid: makeUid(), category: i.category, text: i.text, include: true }))
          : [];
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
        const cats = extractOrderedCategories(draftItems, true) as string[];
        if (current) {
          quickSlots = buildQuickSlotsFromBindings(
            cats,
            $prefs.bindings[current.id] ?? {},
            $prefs.prefix
          ) as Record<string, string>;
        } else {
          fillDefaultQuickSlots(cats);
        }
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
      draftItems = (parseDivergencePages(pages) as { category: string; text: string; page?: number }[]).map((i) => ({
        ...i,
        uid: makeUid(),
        include: true
      }));
      draftGuidance = parseGuidance(pages) as Guidance;
      draftDocumentText = pages.join('\n\n').slice(0, 500000);
      const cats = extractOrderedCategories(draftItems, true) as string[];
      fillDefaultQuickSlots(cats);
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
    clearAllQuickSlots();
    importError = '';
    readProgress = 'Cadastro manual selecionado.';
    if (fileInput) fileInput.value = '';
  }

  function addTextRow() {
    if (draftItems.length >= 500) return;
    const lastCat = draftItems.length ? draftItems[draftItems.length - 1].category : '';
    draftItems = [...draftItems, { uid: makeUid(), category: lastCat, text: '', include: true }];
  }

  function removeTextRow(index: number) {
    draftItems = draftItems.filter((_, i) => i !== index);
    Sound.play('toggle');
  }

  function moveDraftRow(from: number, to: number) {
    if (to < 0 || to >= draftItems.length || from === to) return;
    draftItems = moveArrayItem(draftItems, from, to) as DraftItem[];
    Sound.play('navigate');
  }

  function moveDraftCategory(from: number, to: number) {
    if (to < 0 || to >= noteCategories.length || from === to) return;
    draftItems = moveCategoryInItems(draftItems, from, to, true) as DraftItem[];
    Sound.play('navigate');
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
      // Clean stale categories from quickSlots and pre-populate only on brand-new project if all empty
      const validSet = new Set(noteCategories);
      const cleaned: Record<string, string> = {};
      let anyValid = false;
      for (const k of QUICK_SHORTCUT_KEYS) {
        const val = quickSlots[k] || '';
        cleaned[k] = validSet.has(val) ? val : '';
        if (cleaned[k]) anyValid = true;
      }
      quickSlots = cleaned;
      if (!anyValid && !editingId) {
        fillDefaultQuickSlots(noteCategories);
      }
      modalStep = 'shortcuts';
      Sound.play('navigate');
      return;
    }
    void finalizeProjectSave();
  }

  async function finalizeProjectSave() {
    if (pdfBusy) return;
    const name = cityName.trim();
    const included = draftItems.filter((i) => i.include);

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
      items: included.map((i, idx) => ({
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

    const finalCategories = extractOrderedCategories(entry.items, false) as string[];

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
      p.bindings[entry.id] = applyQuickSlotsToBindings(
        finalCategories,
        quickSlots,
        p.prefix,
        p.bindings[entry.id] ?? {},
        true
      ) as Record<string, string>;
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
  title={modalStep === 'shortcuts' ? 'Definir atalhos por divergência' : editingId ? 'Editar projeto' : 'Adicionar projeto'}
  closeLabel="Fechar cadastro de projeto"
  canDismiss={!pdfBusy}
  maxWidth="510px"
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

    {#if noteCategories.length > 1}
      <div class="cat-order-panel">
        <div class="cat-order-head">
          <span class="field-label" style="margin:0;">ORDEM DAS DIVERGÊNCIAS (ARRASTE PARA REORDENAR)</span>
          <span class="cat-order-hint">{noteCategories.length} categorias</span>
        </div>
        <div class="cat-order-list" role="list" aria-label="Ordem das categorias de divergência">
          {#each noteCategories as cat, cIdx (cat)}
            <div
              role="listitem"
              class={[
                'cat-order-item',
                dragCatIdx === cIdx && 'is-dragging',
                dragOverCatIdx === cIdx && dragCatIdx !== cIdx && 'is-drag-over'
              ]}
              draggable="true"
              ondragstart={(e) => {
                dragCatIdx = cIdx;
                e.dataTransfer?.setData('text/plain', String(cIdx));
              }}
              ondragover={(e) => {
                e.preventDefault();
                dragOverCatIdx = cIdx;
              }}
              ondragleave={() => {
                if (dragOverCatIdx === cIdx) dragOverCatIdx = null;
              }}
              ondrop={(e) => {
                e.preventDefault();
                if (dragCatIdx !== null && dragCatIdx !== cIdx) {
                  moveDraftCategory(dragCatIdx, cIdx);
                }
                dragCatIdx = null;
                dragOverCatIdx = null;
              }}
              ondragend={() => {
                dragCatIdx = null;
                dragOverCatIdx = null;
              }}
            >
              <span class="drag-grip" aria-hidden="true" title="Arrastar divergência">⠿</span>
              <span class="cat-num-badge">{cIdx + 1}.</span>
              <span class="cat-order-name">{cat}</span>
              <div class="row-move-btns">
                <button
                  type="button"
                  disabled={cIdx === 0}
                  aria-label={`Subir categoria ${cat}`}
                  onclick={() => moveDraftCategory(cIdx, cIdx - 1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={cIdx === noteCategories.length - 1}
                  aria-label={`Descer categoria ${cat}`}
                  onclick={() => moveDraftCategory(cIdx, cIdx + 1)}
                >
                  ↓
                </button>
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    <div class="draft-header-bar">
      <p class="small" style="margin:0;">{draftItems.length} texto(s) carregado(s) · arraste para trocar a ordem e numeração.</p>
    </div>

    <div class="draft-items-scroll" role="list" aria-label="Textos de divergência">
      {#each draftItems as item, index (item.uid)}
        <div
          role="listitem"
          class={[
            'draft-row',
            dragRowIdx === index && 'is-dragging',
            dragOverRowIdx === index && dragRowIdx !== index && 'is-drag-over'
          ]}
          draggable="true"
          ondragstart={(e) => {
            if ((e.target as HTMLElement)?.closest('input,textarea')) {
              e.preventDefault();
              return;
            }
            dragRowIdx = index;
            e.dataTransfer?.setData('text/plain', String(index));
          }}
          ondragover={(e) => {
            e.preventDefault();
            dragOverRowIdx = index;
          }}
          ondragleave={() => {
            if (dragOverRowIdx === index) dragOverRowIdx = null;
          }}
          ondrop={(e) => {
            e.preventDefault();
            if (dragRowIdx !== null && dragRowIdx !== index) {
              moveDraftRow(dragRowIdx, index);
            }
            dragRowIdx = null;
            dragOverRowIdx = null;
          }}
          ondragend={() => {
            dragRowIdx = null;
            dragOverRowIdx = null;
          }}
        >
          <div class="draft-row-top">
            <label class="draft-include-label">
              <span class="drag-grip" aria-hidden="true" title="Arrastar linha">⠿</span>
              <input type="checkbox" bind:checked={item.include} />
              <span class="draft-live-num">{draftNumbers[index]?.code || '—'}</span>
              <span>Texto {index + 1}{item.page ? ` · pág. ${item.page}` : ''}</span>
            </label>
            <div class="row-move-btns">
              <button
                type="button"
                disabled={index === 0}
                aria-label={`Subir texto ${index + 1}`}
                onclick={() => moveDraftRow(index, index - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                disabled={index === draftItems.length - 1}
                aria-label={`Descer texto ${index + 1}`}
                onclick={() => moveDraftRow(index, index + 1)}
              >
                ↓
              </button>
              <button
                type="button"
                class="row-del-btn"
                aria-label={`Remover texto ${index + 1}`}
                onclick={() => removeTextRow(index)}
              >
                ×
              </button>
            </div>
          </div>
          <input
            maxlength="120"
            placeholder="Categoria (ex.: Área construída divergente)"
            aria-label={`Categoria do texto ${index + 1}`}
            bind:value={item.category}
          />
          <textarea
            rows="2"
            maxlength="4000"
            placeholder="Texto da divergência…"
            aria-label={`Descrição do texto ${index + 1}`}
            bind:value={item.text}
          ></textarea>
        </div>
      {/each}
    </div>

    <div class="position-buttons">
      <Button variant="secondary" disabled={pdfBusy} onclick={addTextRow}>+ Adicionar divergência</Button>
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
        {#each noteCategories as name, idx (name)}
          <label class="field-label" style="text-transform:none;letter-spacing:0;font-size:11px;">
            {idx + 1}. {name}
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
        Continuar para atalhos →
      </Button>
    </div>
  {:else}
    <div class="shortcuts-step animate-fade-up">
      <p class="shortcuts-intro">
        Defina rapidamente qual divergência ficará em cada atalho (<strong>{prefixLabel} + 1 a 0</strong>).
        Divergências sem atalho continuam aparecendo normalmente na lista do projeto.
      </p>

      <div class="quick-slots-toolbar">
        <span class="slots-count-pill">{assignedSlotCount}/10 atalhos definidos</span>
        <div class="slots-quick-btns">
          <button
            type="button"
            onclick={() => {
              fillDefaultQuickSlots(noteCategories);
              Sound.play('toggle');
            }}
          >
            Preencher 10 primeiras
          </button>
          <button type="button" onclick={clearAllQuickSlots}>
            Limpar atalhos
          </button>
        </div>
      </div>

      <div class="quick-slots-grid">
        {#each QUICK_SHORTCUT_KEYS as slotKey (slotKey)}
          <div class={['quick-slot-row', Boolean(quickSlots[slotKey]) && 'assigned']}>
            <kbd class="quick-shortcut-key">{prefixLabel} + {slotKey}</kbd>
            <select
              aria-label={`Divergência para o atalho ${prefixLabel} + ${slotKey}`}
              value={quickSlots[slotKey] || ''}
              onchange={(e) => handleSlotSelect(slotKey, (e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">— Sem atalho —</option>
              {#each noteCategories as cat, cIdx (cat)}
                <option value={cat}>{cIdx + 1}. {cat}</option>
              {/each}
            </select>
          </div>
        {/each}
      </div>

      {#if noteCategories.length > assignedSlotCount}
        <p class="unassigned-note">
          ✓ {noteCategories.length - assignedSlotCount} divergência(s) ficará(ão) visível(is) na lista sem atalho configurado.
        </p>
      {/if}

      <div class="shortcuts-actions">
        <Button variant="secondary" style="width:auto;" onclick={() => (modalStep = 'form')}>
          ← Voltar
        </Button>
        <Button variant="primary" onclick={() => void finalizeProjectSave()}>
          Salvar projeto e concluir
        </Button>
      </div>
    </div>
  {/if}
</Modal>

<style>
  .cat-order-panel {
    margin-top: 10px;
    padding: 9px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    background: var(--surface-subtle);
  }

  .cat-order-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
  }

  .cat-order-hint {
    font-size: 10px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 2px 7px;
    border-radius: var(--radius-pill);
  }

  .cat-order-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 150px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .cat-order-item {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
    font-size: 11px;
    cursor: grab;
    transition: border-color 0.16s ease, background 0.16s ease, opacity 0.16s ease;
  }

  .cat-order-item:active {
    cursor: grabbing;
  }

  .cat-order-item.is-dragging,
  .draft-row.is-dragging {
    opacity: 0.48;
  }

  .cat-order-item.is-drag-over,
  .draft-row.is-drag-over {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .drag-grip {
    color: var(--ink-muted);
    font-size: 12px;
    line-height: 1;
    cursor: grab;
    user-select: none;
  }

  .cat-num-badge,
  .draft-live-num {
    font-size: 10px;
    font-weight: 800;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 1px 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
  }

  .cat-order-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--ink-primary);
  }

  .draft-header-bar {
    margin: 10px 0 6px;
  }

  .draft-items-scroll {
    max-height: 230px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-right: 2px;
  }

  .draft-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 4px;
  }

  .draft-include-label {
    font-size: 10.5px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .row-move-btns {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .row-move-btns button {
    width: 21px;
    height: 21px;
    display: grid;
    place-items: center;
    border-radius: var(--radius-xs);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    padding: 0;
  }

  .row-move-btns button:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--accent);
  }

  .row-move-btns button:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .row-move-btns button.row-del-btn {
    color: var(--danger);
    border-color: rgba(200, 48, 35, 0.3);
  }

  .row-move-btns button.row-del-btn:hover {
    background: rgba(200, 48, 35, 0.12);
    border-color: var(--danger);
  }

  .shortcuts-step {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .shortcuts-intro {
    margin: 0;
    font-size: 11.5px;
    color: var(--ink-secondary);
    line-height: 1.5;
  }

  .quick-slots-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .slots-count-pill {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 3px 9px;
    border-radius: var(--radius-pill);
  }

  .slots-quick-btns {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .slots-quick-btns button {
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    color: var(--ink-secondary);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .slots-quick-btns button:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .quick-slots-grid {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 290px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .quick-slot-row {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
  }

  .quick-slot-row.assigned {
    border-color: rgba(45, 98, 136, 0.38);
    background: var(--surface-card);
  }

  .quick-slot-row select {
    margin: 0;
    padding: 5px 8px;
    font-size: 11px;
  }

  .quick-shortcut-key {
    font-size: 10px;
    font-weight: 700;
    padding: 4px 7px;
    text-align: center;
    border-radius: var(--radius-xs);
    background: var(--accent);
    color: var(--accent-ink);
    white-space: nowrap;
  }

  .unassigned-note {
    margin: 0;
    font-size: 10.8px;
    color: var(--ink-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    padding: 6px 9px;
    border-radius: var(--radius-sm);
  }

  .shortcuts-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
  }
</style>
