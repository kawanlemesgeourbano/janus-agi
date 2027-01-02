<script lang="ts">
  import Modal from '../../components/common/Modal.svelte';
  import Button from '../../components/common/Button.svelte';
  import { activeCity, activeModal, notify, pickerState, prefs, updatePrefs } from '../../app/state';
  import { closeCategory, pickCategoryItem, resizePickerWindow } from '../../app/navigation';
  import { formatDivergenceWithVision, visionActive, visionLive } from '../vision/monitor';

  let open = $derived($activeModal === 'category-picker' && $pickerState.active);
  let optionViews = $derived(
    $pickerState.items.map((item, index) => ({
      item,
      index,
      view: formatDivergenceWithVision(item, $activeCity, $visionLive, $visionActive)
    }))
  );

  function toggleGuidance() {
    updatePrefs((p) => {
      p.showPickerGuidance = !p.showPickerGuidance;
    });
    void resizePickerWindow().catch(() => notify('Não foi possível ajustar o tamanho da janela.', true));
  }

  function handleKeydown(e: KeyboardEvent) {
    const len = $pickerState.items.length;
    if (!len) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      pickerState.update((s) => ({ ...s, index: (s.index + (e.key === 'ArrowDown' ? 1 : -1) + len) % len }));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      pickerState.update((s) => ({ ...s, index: e.key === 'Home' ? 0 : len - 1 }));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void pickCategoryItem($pickerState.index);
    }
  }
</script>

<Modal
  {open}
  id="category-picker"
  eyebrow="ESCOLHA A DIVERGÊNCIA"
  title={$pickerState.title}
  closeLabel="Fechar opções"
  maxWidth="420px"
  onclose={() => void closeCategory()}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div onkeydown={handleKeydown} style="display:flex;flex-direction:column;gap:8px;">
    {#if $visionActive}
      <div class="vision-picker-top-strip" role="status">
        <strong>Vision</strong>
        <span>Lote: <b>{$visionLive.lotValue ? `${$visionLive.lotValue} m²` : $visionLive.lotZero ? '0,00 m²' : '—'}</b></span>
        <span>Construção: <b>{$visionLive.builtValue ? `${$visionLive.builtValue} m²` : $visionLive.builtZero ? '0,00 m²' : '—'}</b></span>
      </div>
    {/if}

    <Button
      variant="chip"
      style="align-self:flex-start;"
      aria-expanded={$prefs.showPickerGuidance}
      onclick={toggleGuidance}
    >
      {$prefs.showPickerGuidance ? 'Ocultar orientações' : 'Mostrar orientações'}
    </Button>

    {#if $prefs.showPickerGuidance}
      <div
        style="max-height:140px;overflow-y:auto;border:1px solid var(--border-card);border-radius:var(--radius-sm);background:var(--surface-subtle);padding:9px 11px;font-size:11px;line-height:1.6;"
      >
        {#each $pickerState.note.split('\n').filter((l) => l.trim()) as line, i (i)}
          <p style="margin:0 0 6px;">{line}</p>
        {/each}
      </div>
    {/if}

    <p class="small" data-help style="margin:0;">
      ↑ ↓ para escolher · Enter para {$prefs.copyMode === 'paste' ? 'colar' : 'copiar'} · Esc para voltar
    </p>

    <div class="picker-options" role="listbox" aria-label="Opções da divergência">
      {#each optionViews as entry (entry.item.key)}
        <button
          type="button"
          class={['picker-option', entry.view.adjusted && 'vision-adjusted']}
          role="option"
          aria-selected={entry.index === $pickerState.index}
          onfocus={() => pickerState.update((s) => ({ ...s, index: entry.index }))}
          onclick={() => void pickCategoryItem(entry.index)}
        >
          {#if entry.view.adjusted && entry.view.badge}
            <span class="vision-picker-pill">{entry.view.badge}</span>
          {/if}
          <span>{entry.view.text}</span>
        </button>
      {/each}
    </div>
  </div>
</Modal>

<style>
  .vision-picker-top-strip {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: linear-gradient(90deg, rgba(34, 139, 94, 0.14) 0%, var(--surface-card-strong) 85%);
    border: 1px solid rgba(34, 139, 94, 0.36);
    font-size: 10.5px;
    color: var(--ink-secondary);
  }

  .vision-picker-top-strip strong {
    color: var(--success);
    font-weight: 700;
  }

  .vision-picker-top-strip b {
    color: var(--ink-primary);
  }

  .picker-option.vision-adjusted {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    border-color: rgba(34, 139, 94, 0.45);
  }

  .vision-picker-pill {
    font-size: 9.5px;
    font-weight: 700;
    padding: 1px 7px;
    border-radius: var(--radius-pill);
    background: rgba(34, 139, 94, 0.16);
    color: var(--success);
  }
</style>
