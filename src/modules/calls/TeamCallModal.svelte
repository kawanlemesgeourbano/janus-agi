<script lang="ts">
  import Modal from '../../components/common/Modal.svelte';
  import Button from '../../components/common/Button.svelte';
  import { projectLabel } from '../../models/project-ui.mjs';
  import {
    activeCity,
    activeModal,
    authUser,
    openLoginScreen,
    prefs,
    systemName
  } from '../../app/state';
  import { SECTORS } from '../../app/config';
  import {
    CALL_CATEGORIES,
    filterAndGroupRecipients,
    getRecipientCooldownState
  } from './team-calls.mjs';
  import {
    callCooldowns,
    cooldownNow,
    directoryError,
    directoryLoading,
    outgoingCalls,
    rawDirectoryRows,
    refreshTeamDirectory,
    sendTeamCall,
    sendingRecipientKey,
    teamCallReadiness,
    type TeamRecipientGroup
  } from './team-calls-service';

  let open = $derived($activeModal === 'team-call');
  let selectedCategoryId = $state('ajuda-projeto');
  let searchQuery = $state('');
  let callNote = $state('');
  let wasOpen = false;

  $effect(() => {
    if (open && !wasOpen) {
      wasOpen = true;
      if ($teamCallReadiness.ready) {
        void refreshTeamDirectory();
      }
    } else if (!open) {
      wasOpen = false;
    }
  });

  let selectedCategory = $derived(
    CALL_CATEGORIES.find((c: { id: string }) => c.id === selectedCategoryId) || CALL_CATEGORIES[0]
  );

  let activeProjectLabel = $derived(
    $activeCity.name ? projectLabel($activeCity.name) : 'Nenhum projeto selecionado'
  );

  let callerDisplayName = $derived(
    ($prefs.name || $authUser?.displayName || $systemName || 'Usuário local').trim()
  );

  let callerSectorLabel = $derived(
    SECTORS.find((s) => s.id === ($authUser?.adminSector || $prefs.sector || 'producao'))?.label ?? 'Produção'
  );

  let groupedRecipients = $derived(
    filterAndGroupRecipients($rawDirectoryRows, $authUser, searchQuery) as TeamRecipientGroup[]
  );

  let cooldownByKey = $derived.by(() => {
    const map: Record<string, ReturnType<typeof getRecipientCooldownState>> = {};
    for (const grp of groupedRecipients) {
      for (const person of grp.members) {
        map[person.key] = getRecipientCooldownState($callCooldowns, person.key, $cooldownNow);
      }
    }
    return map;
  });

  function closeModal() {
    activeModal.set(null);
  }
</script>

<Modal
  {open}
  id="team-call-modal"
  eyebrow="COMUNICAÇÃO ENTRE SETORES"
  title="Chamar apoio ou gestão"
  closeLabel="Fechar chamados"
  maxWidth="478px"
  onclose={closeModal}
>
  <div class="call-modal-body">
    <!-- Connection & Login Status Bar -->
    <div class="readiness-bar" role="status">
      <span class={['status-chip', $teamCallReadiness.online ? 'ok' : 'off']}>
        <i></i> Rede {$teamCallReadiness.online ? 'conectada' : 'offline'}
      </span>
      <span class={['status-chip', $teamCallReadiness.dbConfigured ? 'ok' : 'warn']}>
        <i></i> Banco {$teamCallReadiness.dbConfigured ? 'ativo' : 'aguardando ativação'}
      </span>
      <span class={['status-chip', $teamCallReadiness.loggedIn ? 'ok' : 'warn']}>
        <i></i> {$teamCallReadiness.loggedIn ? 'Conta conectada' : 'Conta local'}
      </span>
    </div>

    <!-- Category Selector (auto-includes active project on Ajuda / Auxílio com projeto) -->
    <div class="section-block">
      <span class="field-label" style="margin:0 0 5px;">CATEGORIA DO CHAMADO</span>
      <div class="category-cards">
        {#each CALL_CATEGORIES as cat (cat.id)}
          <button
            type="button"
            class={['cat-card', selectedCategoryId === cat.id && 'active']}
            onclick={() => (selectedCategoryId = cat.id)}
          >
            <div class="cat-card-top">
              <strong>{cat.label}</strong>
              {#if cat.includeProject}
                <span class="project-pill">Projeto: {activeProjectLabel}</span>
              {/if}
            </div>
            <small>{cat.description}</small>
          </button>
        {/each}
      </div>
    </div>

    <!-- Optional short note -->
    <div class="section-block">
      <label class="field-label" style="margin:0 0 4px;" for="team-call-note">
        OBSERVAÇÃO RÁPIDA (OPCIONAL)
      </label>
      <input
        id="team-call-note"
        maxlength="180"
        placeholder="Ex.: Dúvida no CCI 1042 ou validação de edícula…"
        bind:value={callNote}
      />
    </div>

    {#if !$teamCallReadiness.ready}
      <div class="prereq-card">
        <div class="prereq-head">
          <strong>Pronto para operar com Login + Banco de Dados</strong>
          {#if !$teamCallReadiness.loggedIn}
            <Button variant="primary" style="width:auto;padding:6px 13px;font-size:11px;" onclick={openLoginScreen}>
              Entrar na conta
            </Button>
          {/if}
        </div>
        <p>
          Assim que o banco de dados e o seu login estiverem ativos na rede, você poderá chamar com 1 clique:
        </p>
        <ul class="eligible-preview-list">
          <li><b>Gerência:</b> qualquer integrante conectado</li>
          <li><b>Atendimento Externo:</b> qualquer integrante conectado</li>
          <li><b>Controle de Qualidade:</b> especificamente <b>Kawan Lemes</b> ou <b>Iloisa</b></li>
        </ul>
        <div class="preview-card-sample">
          <span class="sample-eyebrow">PRÉVIA DA NOTIFICAÇÃO ENVIADA</span>
          <strong>{callerDisplayName} · {callerSectorLabel}</strong>
          <span>{$authUser?.email || 'seu.email@empresa.com.br'}</span>
          <span class="sample-cat">
            {selectedCategory.label}
            {#if selectedCategory.includeProject}
              · <b>{activeProjectLabel}</b>
            {/if}
          </span>
        </div>
      </div>
    {:else}
      <!-- Live Recipient Directory -->
      <div class="directory-header">
        <input
          type="search"
          placeholder="Buscar por nome, setor ou e-mail…"
          aria-label="Buscar pessoa para chamar"
          bind:value={searchQuery}
        />
        <Button
          variant="secondary"
          style="width:auto;padding:0 11px;flex-shrink:0;font-size:11px;"
          disabled={$directoryLoading}
          onclick={() => void refreshTeamDirectory()}
        >
          {$directoryLoading ? 'Buscando…' : 'Atualizar'}
        </Button>
      </div>

      {#if $directoryError}
        <p class="error" role="alert" style="margin:0;">{$directoryError}</p>
      {/if}

      <div class="recipients-scroll" aria-label="Pessoas disponíveis para chamado">
        {#if $directoryLoading && !groupedRecipients.length}
          <p class="empty-dir">Consultando integrantes disponíveis no banco de dados…</p>
        {:else if !groupedRecipients.length}
          <div class="empty-dir">
            <strong>Nenhum destinatário elegível encontrado</strong>
            <p>
              Podem ser chamados integrantes da <b>Gerência</b>, <b>Atendimento Externo</b> e, no
              <b>Controle de Qualidade</b>, <b>Kawan Lemes</b> ou <b>Iloisa</b>.
            </p>
          </div>
        {:else}
          {#each groupedRecipients as grp (grp.sector)}
            <div class="sector-group">
              <span class="sector-group-title">{grp.title}</span>
              {#each grp.members as person (person.key)}
                <div class={['person-row', cooldownByKey[person.key]?.blocked && 'is-cooldown']}>
                  <div class="person-avatar" aria-hidden="true">
                    {(person.displayName[0] || 'U').toUpperCase()}
                  </div>
                  <div class="person-meta">
                    <strong>{person.displayName}</strong>
                    <span>{person.sectorLabel}{person.email ? ` · ${person.email}` : ''}</span>
                  </div>
                  <div class="person-action">
                    {#if cooldownByKey[person.key]?.blocked}
                      <span
                        class={['cooldown-pill', cooldownByKey[person.key]?.status === 'busy' && 'busy']}
                        title="Bloqueio temporário automático"
                      >
                        {cooldownByKey[person.key]?.label}
                      </span>
                    {:else}
                      <Button
                        variant="primary"
                        style="width:auto;padding:5px 12px;font-size:11px;"
                        disabled={$sendingRecipientKey === person.key}
                        onclick={() =>
                          void sendTeamCall({
                            recipient: person,
                            categoryId: selectedCategoryId,
                            note: callNote
                          })}
                      >
                        {$sendingRecipientKey === person.key ? 'Chamando…' : 'Chamar'}
                      </Button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/each}
        {/if}
      </div>
    {/if}

    {#if $outgoingCalls.length > 0}
      <div class="recent-calls-box">
        <span class="field-label" style="margin:0 0 4px;">SEUS CHAMADOS RECENTES</span>
        {#each $outgoingCalls.slice(0, 3) as sent (sent.id)}
          <div class="sent-call-row">
            <span>
              <b>{sent.recipient_name}</b> · {sent.category_label}
              {#if sent.project_name}({sent.project_name}){/if}
            </span>
            <span class={['sent-status', sent.status]}>
              {sent.status === 'busy'
                ? 'Ocupado(a) · 1h'
                : sent.status === 'confirmed'
                  ? 'Confirmado ✓'
                  : 'Enviado · 10 min'}
            </span>
          </div>
        {/each}
      </div>
    {/if}

    <p class="rules-footnote">
      Regras automáticas: resposta <b>Ocupado(a)</b> bloqueia novo envio por <b>1 hora</b>; confirmação ou ausência de resposta libera novo envio após <b>10 minutos</b>.
    </p>
  </div>
</Modal>

<style>
  .call-modal-body {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .readiness-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: var(--radius-pill);
    font-size: 10px;
    font-weight: 700;
    border: 1px solid var(--border-subtle);
    background: var(--surface-subtle);
    color: var(--ink-secondary);
  }

  .status-chip i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-muted);
  }

  .status-chip.ok i {
    background: var(--success);
  }

  .status-chip.warn i {
    background: #d9822b;
  }

  .status-chip.off i {
    background: var(--danger);
  }

  .section-block {
    display: flex;
    flex-direction: column;
  }

  .section-block input {
    margin: 0;
    font-size: 11.5px;
  }

  .category-cards {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .cat-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface-card);
    text-align: left;
    cursor: pointer;
    transition: border-color 0.16s ease, background 0.16s ease;
  }

  .cat-card:hover {
    border-color: var(--accent);
  }

  .cat-card.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .cat-card-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cat-card-top strong {
    font-size: 11.5px;
    color: var(--ink-primary);
  }

  .cat-card.active .cat-card-top strong {
    color: var(--accent);
  }

  .project-pill {
    font-size: 9.8px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background: var(--surface-card-strong);
    border: 1px solid var(--border-subtle);
    color: var(--accent);
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cat-card small {
    font-size: 10.4px;
    color: var(--ink-muted);
    line-height: 1.35;
  }

  .prereq-card {
    padding: 11px 12px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(45, 98, 136, 0.32);
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .prereq-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .prereq-head strong {
    font-size: 11.8px;
    color: var(--ink-primary);
  }

  .prereq-card p {
    margin: 0;
    font-size: 11px;
    color: var(--ink-secondary);
    line-height: 1.45;
  }

  .eligible-preview-list {
    margin: 0;
    padding-left: 16px;
    font-size: 10.8px;
    color: var(--ink-secondary);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .preview-card-sample {
    margin-top: 2px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-card-strong);
    border: 1px dashed var(--border-control);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sample-eyebrow {
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.07em;
    color: var(--accent);
  }

  .preview-card-sample strong {
    font-size: 11.3px;
    color: var(--ink-primary);
  }

  .preview-card-sample span {
    font-size: 10.3px;
    color: var(--ink-muted);
  }

  .sample-cat {
    color: var(--ink-secondary) !important;
    margin-top: 2px;
  }

  .directory-header {
    display: flex;
    gap: 6px;
  }

  .directory-header input {
    margin: 0;
    flex: 1;
    font-size: 11.5px;
  }

  .recipients-scroll {
    max-height: 225px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding-right: 2px;
  }

  .empty-dir {
    padding: 14px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    background: var(--surface-subtle);
    text-align: center;
    font-size: 11px;
    color: var(--ink-secondary);
  }

  .empty-dir p {
    margin: 4px 0 0;
    font-size: 10.5px;
    color: var(--ink-muted);
  }

  .sector-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .sector-group-title {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-muted);
    padding-left: 2px;
  }

  .person-row {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 7px 9px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    background: var(--surface-card-strong);
  }

  .person-row.is-cooldown {
    opacity: 0.78;
    background: var(--surface-subtle);
  }

  .person-avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 11.5px;
    font-weight: 800;
    color: #fff;
    background: linear-gradient(135deg, #2d6288 0%, #4b89b4 100%);
    flex-shrink: 0;
  }

  .person-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .person-meta strong {
    font-size: 11.8px;
    color: var(--ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .person-meta span {
    font-size: 10.2px;
    color: var(--ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .person-action {
    flex-shrink: 0;
  }

  .cooldown-pill {
    display: inline-block;
    padding: 4px 8px;
    border-radius: var(--radius-pill);
    font-size: 10px;
    font-weight: 700;
    background: var(--surface-muted);
    color: var(--ink-secondary);
    border: 1px solid var(--border-subtle);
    white-space: nowrap;
  }

  .cooldown-pill.busy {
    background: rgba(200, 48, 35, 0.1);
    color: var(--danger);
    border-color: rgba(200, 48, 35, 0.28);
  }

  .recent-calls-box {
    padding: 8px 10px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sent-call-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 10.6px;
    color: var(--ink-secondary);
  }

  .sent-status {
    font-size: 9.8px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background: var(--surface-card);
    white-space: nowrap;
  }

  .sent-status.confirmed {
    color: var(--success);
    background: rgba(34, 139, 94, 0.14);
  }

  .sent-status.busy {
    color: var(--danger);
    background: rgba(200, 48, 35, 0.12);
  }

  .rules-footnote {
    margin: 0;
    font-size: 10.2px;
    color: var(--ink-muted);
    line-height: 1.4;
  }
</style>
