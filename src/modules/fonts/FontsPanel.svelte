<script lang="ts">
  import Button from '../../components/common/Button.svelte';
  import type { FontRole } from './fonts';
  import { fontStatus, reactMascot } from '../../app/state';

  let {
    onSelectFont,
    onRestoreFont
  }: {
    onSelectFont: (role: FontRole, file: File) => void;
    onRestoreFont: (role: FontRole) => void;
  } = $props();

  let activeFontName = $derived(
    $fontStatus.selectedNames.body ||
      $fontStatus.selectedNames.title ||
      $fontStatus.selectedNames.subtitle ||
      ''
  );

  function handlePick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      reactMascot('proud', 'toggle');
      onSelectFont('body', file);
      input.value = '';
    }
  }

  function handleRestoreAll() {
    onRestoreFont('body');
  }
</script>

<div class="fonts-panel">
  <div class="fonts-single-row">
    <label class="plugin-import-button">
      Escolher arquivo
      <input
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        aria-label="Escolher arquivo de fonte"
        disabled={$fontStatus.busy}
        onchange={handlePick}
      />
    </label>
    {#if activeFontName}
      <Button variant="ghost" disabled={$fontStatus.busy} onclick={handleRestoreAll}>
        Restaurar
      </Button>
    {/if}
  </div>

  {#if activeFontName || $fontStatus.busy}
    <p class="small" role="status" style="margin:6px 0 0;">
      {$fontStatus.busy ? 'Aplicando fonte em todo o sistema…' : `Ativa: ${activeFontName}`}
    </p>
  {/if}
</div>

<style>
  .fonts-single-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>
