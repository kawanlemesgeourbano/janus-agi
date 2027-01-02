<script lang="ts">
  import {
    incomingCalls,
    respondToIncomingCall
  } from './team-calls-service';
</script>

{#if $incomingCalls.length > 0}
  <aside class="incoming-calls-stack" aria-live="assertive" aria-label="Chamados recebidos">
    {#each $incomingCalls as call (call.id)}
      <div class="incoming-call-card animate-pop" role="alertdialog" aria-labelledby={`call-title-${call.id}`}>
        <div class="call-header">
          <span class="call-pulse-dot" aria-hidden="true"></span>
          <span class="call-eyebrow">CHAMADO RECEBIDO NO JANUS</span>
        </div>

        <div class="caller-info">
          <strong id={`call-title-${call.id}`}>{call.caller_name}</strong>
          <span class="caller-meta">{call.caller_sector_label} · {call.caller_email}</span>
        </div>

        <div class="call-topic-box">
          <span class="call-cat-badge">{call.category_label}</span>
          {#if call.project_name}
            <span class="call-proj-badge">Projeto: <b>{call.project_name}</b></span>
          {/if}
          {#if call.note}
            <p class="call-note-text">“{call.note}”</p>
          {/if}
        </div>

        <div class="call-actions">
          <button
            type="button"
            class="btn-confirm"
            onclick={() => void respondToIncomingCall(call, 'confirmed')}
          >
            ✓ Confirmar
          </button>
          <button
            type="button"
            class="btn-busy"
            title="Informa que você está ocupado(a) e bloqueia novos chamados desta pessoa por 1 hora"
            onclick={() => void respondToIncomingCall(call, 'busy')}
          >
            ⏳ Estou ocupado(a) (1h)
          </button>
        </div>
      </div>
    {/each}
  </aside>
{/if}

<style>
  .incoming-calls-stack {
    position: fixed;
    top: 46px;
    right: 12px;
    left: 12px;
    z-index: 80;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 390px;
    margin-left: auto;
    pointer-events: none;
  }

  .incoming-call-card {
    pointer-events: auto;
    padding: 12px 13px;
    border-radius: var(--radius-modal);
    background: var(--surface-modal);
    border: 1.5px solid var(--accent);
    box-shadow: 0 16px 42px rgba(10, 22, 36, 0.34);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .call-header {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .call-pulse-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 4px var(--accent-soft);
    animation: callPulse 1.4s ease-in-out infinite;
  }

  @keyframes callPulse {
    0%,
    100% {
      transform: scale(1);
      opacity: 1;
    }
    50% {
      transform: scale(1.2);
      opacity: 0.55;
    }
  }

  .call-eyebrow {
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--accent);
  }

  .caller-info {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .caller-info strong {
    font-size: 13.5px;
    color: var(--ink-primary);
  }

  .caller-meta {
    font-size: 10.8px;
    color: var(--ink-muted);
    word-break: break-all;
  }

  .call-topic-box {
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .call-cat-badge {
    font-size: 11px;
    font-weight: 700;
    color: var(--ink-primary);
  }

  .call-proj-badge {
    font-size: 10.5px;
    color: var(--accent);
  }

  .call-note-text {
    margin: 2px 0 0;
    font-size: 10.8px;
    font-style: italic;
    color: var(--ink-secondary);
  }

  .call-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
  }

  .btn-confirm,
  .btn-busy {
    padding: 7px 10px;
    border-radius: var(--radius-md);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 0.14s ease, filter 0.15s ease;
  }

  .btn-confirm {
    background: var(--accent);
    color: var(--accent-ink);
    border: 1px solid var(--accent);
  }

  .btn-confirm:hover {
    filter: brightness(1.07);
    transform: translateY(-1px);
  }

  .btn-busy {
    background: rgba(200, 48, 35, 0.1);
    color: var(--danger);
    border: 1px solid rgba(200, 48, 35, 0.35);
  }

  .btn-busy:hover {
    background: #c62828;
    border-color: #c62828;
    color: #fff;
    transform: translateY(-1px);
  }
</style>
