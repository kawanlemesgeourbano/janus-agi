<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title?: string;
    badge?: string;
    description?: string;
    muted?: boolean;
    class?: string;
    children?: Snippet;
  }

  let { title = '', badge = '', description = '', muted = false, class: className = '', children }: Props = $props();
</script>

<div class={`j-card ${muted ? 'j-card-muted' : ''} ${className}`}>
  {#if title}
    <div class="j-card-head">
      <h3>{title}</h3>
      {#if badge}
        <span class="j-card-badge">{badge}</span>
      {/if}
    </div>
  {/if}
  {#if description}
    <p class="j-card-desc">{description}</p>
  {/if}
  {@render children?.()}
</div>

<style>
  .j-card {
    background: var(--surface-card-strong);
    border: 1px solid var(--border-card);
    border-radius: var(--radius-md);
    padding: 11px 13px;
    box-shadow: 0 2px 10px rgba(24, 48, 68, 0.035);
    transition:
      border-radius 0.2s ease,
      border-color 0.2s ease,
      box-shadow 0.2s ease,
      transform 0.2s ease;
  }

  .j-card:hover {
    border-color: var(--border-control);
    box-shadow: 0 4px 14px rgba(24, 48, 68, 0.06);
  }

  .j-card-muted {
    background: var(--surface-muted);
    box-shadow: none;
  }

  .j-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 6px;
  }

  .j-card h3 {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--accent);
    font-weight: 700;
    margin: 0;
    letter-spacing: -0.1px;
  }

  .j-card h3::before {
    content: '';
    width: 3.5px;
    height: 11px;
    border-radius: 99px;
    background: linear-gradient(180deg, var(--accent) 0%, rgba(60, 98, 124, 0.45) 100%);
    flex-shrink: 0;
  }

  .j-card-badge {
    font-size: 9.5px;
    font-weight: 700;
    color: var(--ink-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    padding: 2px 7px;
    border-radius: var(--radius-pill);
  }

  .j-card-desc {
    font-size: 10px;
    line-height: 1.5;
    color: var(--ink-muted);
    margin: 0 0 7px;
  }
</style>
