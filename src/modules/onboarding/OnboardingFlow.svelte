<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import MascotCanvas from '../avatar/MascotCanvas.svelte';
  import { setupLogo } from '../avatar/logo';
  import Button from '../../components/common/Button.svelte';
  import {
    APP_VERSION,
    FONT_PRESETS,
    SECTORS,
    type FontPreset,
    type SectorId
  } from '../../app/config';
  import { supabaseService } from '../../services/supabase';
  import { tauriService } from '../../services/tauri';
  import {
    authUser,
    botEngine,
    completeOnboardingPreferences,
    completeSupabaseAuth,
    onboardingStage,
    prefs,
    reactMascot,
    savePrefs,
    setCornerMode,
    setFontPreset,
    setTheme,
    startLocalAccount,
    systemName,
    updatePrefs
  } from '../../app/state';
  import { Sound } from '../avatar/sound';

  type AuthView = 'choice' | 'login' | 'signup' | 'confirm' | 'reset';
  type IntroPhase = 'portal' | 'wave' | 'logo' | 'ready';

  let logoCanvas: HTMLCanvasElement | undefined = $state();
  let introPhase = $state<IntroPhase>('portal');
  let view = $state<AuthView>('choice');

  let email = $state('');
  let password = $state('');
  let confirmPassword = $state('');
  let otpCode = $state('');
  let showPassword = $state(false);
  let displayName = $state('');
  let resetStep = $state<'request' | 'verify'>('request');

  let busy = $state(false);
  let errorMsg = $state('');
  let infoMsg = $state('');
  let canConfirmNow = $state(false);
  let resendCooldown = $state(0);
  let resolvedSector = $state<SectorId>('producao');
  let resolvingSector = $state(false);

  let introTimers: number[] = [];
  let cooldownInterval = 0;
  let sectorLookupTimer = 0;
  let sectorLookupSeq = 0;

  let resolvedSectorLabel = $derived(
    SECTORS.find((s) => s.id === resolvedSector)?.label ?? 'Produção'
  );

  let passwordsTyped = $derived(password.length > 0 && confirmPassword.length > 0);
  let passwordsMatch = $derived(password.length >= 6 && password === confirmPassword);
  let passwordMismatch = $derived(confirmPassword.length > 0 && password !== confirmPassword);

  function clearIntroTimers() {
    for (const id of introTimers) window.clearTimeout(id);
    introTimers = [];
  }

  function startSplash() {
    clearIntroTimers();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      introPhase = 'ready';
      botEngine.greet(4.6);
      return;
    }
    introPhase = 'portal';
    introTimers.push(
      window.setTimeout(() => {
        introPhase = 'wave';
        botEngine.greet(4.8);
        Sound.play('wave');
      }, 340),
      window.setTimeout(() => {
        introPhase = 'logo';
      }, 1150),
      window.setTimeout(() => {
        introPhase = 'ready';
      }, 2150)
    );
  }

  function skipSplash() {
    if (introPhase !== 'ready') {
      clearIntroTimers();
      introPhase = 'ready';
    }
  }

  function startResendCooldown(seconds = 45) {
    window.clearInterval(cooldownInterval);
    resendCooldown = seconds;
    cooldownInterval = window.setInterval(() => {
      if (resendCooldown <= 1) {
        resendCooldown = 0;
        window.clearInterval(cooldownInterval);
      } else {
        resendCooldown -= 1;
      }
    }, 1000);
  }

  function scheduleSectorLookup(rawName: string) {
    window.clearTimeout(sectorLookupTimer);
    const admin = $authUser?.adminSector;
    if (
      admin === 'gerencia' ||
      admin === 'producao' ||
      admin === 'controle-qualidade' ||
      admin === 'atendimento-externo'
    ) {
      resolvedSector = admin;
      resolvingSector = false;
      return;
    }
    const clean = rawName.trim();
    if (!clean) {
      resolvedSector = 'producao';
      resolvingSector = false;
      return;
    }
    const seq = ++sectorLookupSeq;
    resolvingSector = true;
    sectorLookupTimer = window.setTimeout(async () => {
      const found = await supabaseService.lookupSectorByName(clean);
      if (seq === sectorLookupSeq) {
        resolvedSector = found;
        resolvingSector = false;
      }
    }, 260);
  }

  $effect(() => {
    if ($onboardingStage === 'welcome') {
      errorMsg = '';
      infoMsg = '';
      canConfirmNow = false;
      if (logoCanvas) {
        void setupLogo(logoCanvas).catch(() => {});
      }
    } else if ($onboardingStage === 'preferences') {
      const defaultName = ($prefs.name || $authUser?.displayName || $systemName || '').trim();
      if (!$prefs.name && defaultName) {
        updatePrefs((p) => {
          p.name = defaultName.slice(0, 100);
        });
      }
      scheduleSectorLookup(defaultName);
    }
  });

  onMount(() => {
    startSplash();
    if (logoCanvas) {
      void setupLogo(logoCanvas).catch(() => {});
    }
  });

  onDestroy(() => {
    clearIntroTimers();
    window.clearInterval(cooldownInterval);
    window.clearTimeout(sectorLookupTimer);
  });

  function switchAuthView(next: AuthView) {
    skipSplash();
    view = next;
    errorMsg = '';
    infoMsg = '';
    canConfirmNow = false;
    if (next === 'reset') {
      resetStep = 'request';
      otpCode = '';
      password = '';
      confirmPassword = '';
    } else if (next === 'confirm') {
      otpCode = '';
    } else if (next === 'login' || next === 'signup') {
      confirmPassword = '';
    }
    Sound.play('navigate');
  }

  function chooseLocal() {
    skipSplash();
    errorMsg = '';
    infoMsg = '';
    startLocalAccount();
  }

  async function handleAuthSubmit(e: Event) {
    e.preventDefault();
    if (busy) return;
    errorMsg = '';
    infoMsg = '';
    canConfirmNow = false;

    if (view === 'signup') {
      if (password.length < 6) {
        errorMsg = 'A senha deve ter pelo menos 6 caracteres.';
        return;
      }
      if (password !== confirmPassword) {
        errorMsg = 'As senhas informadas não coincidem. Verifique os dois campos.';
        return;
      }
    }

    if (view === 'reset' && resetStep === 'verify') {
      if (otpCode.replace(/\s+/g, '').length < 6) {
        errorMsg = 'Digite o código de 6 dígitos enviado ao seu e-mail.';
        return;
      }
      if (password.length < 6) {
        errorMsg = 'A nova senha deve ter pelo menos 6 caracteres.';
        return;
      }
      if (password !== confirmPassword) {
        errorMsg = 'As senhas informadas não coincidem.';
        return;
      }
    }

    busy = true;
    try {
      if (view === 'login') {
        const user = await supabaseService.signInWithEmail(email, password);
        password = '';
        completeSupabaseAuth(user);
      } else if (view === 'signup') {
        const res = await supabaseService.signUpWithEmail(email, password, displayName);
        password = '';
        confirmPassword = '';
        if (res.needsConfirmation) {
          view = 'confirm';
          otpCode = '';
          infoMsg = `Enviamos a confirmação para ${email.trim()}. Digite o código de 6 dígitos abaixo ou confirme pelo e-mail.`;
          startResendCooldown(30);
          reactMascot('happy', 'connected');
        } else if (res.user) {
          completeSupabaseAuth(res.user);
        }
      } else if (view === 'confirm') {
        const user = await supabaseService.verifySignupOtp(email, otpCode);
        otpCode = '';
        completeSupabaseAuth(user);
      } else if (view === 'reset') {
        if (resetStep === 'request') {
          await supabaseService.resetPassword(email);
          resetStep = 'verify';
          otpCode = '';
          password = '';
          confirmPassword = '';
          infoMsg = `Código de recuperação enviado para ${email.trim()}! Confira sua caixa de entrada ou spam.`;
          startResendCooldown(30);
          reactMascot('happy', 'connected');
        } else {
          const user = await supabaseService.verifyRecoveryAndSetPassword(email, otpCode, password);
          otpCode = '';
          password = '';
          confirmPassword = '';
          infoMsg = 'Senha atualizada com sucesso!';
          completeSupabaseAuth(user);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errorMsg = msg;
      if (msg.toLowerCase().includes('confirme seu e-mail')) {
        canConfirmNow = true;
      }
      reactMascot('glitch', 'glitch');
    } finally {
      busy = false;
    }
  }

  async function handleResendConfirmation() {
    if (busy || resendCooldown > 0 || !email.trim()) return;
    busy = true;
    errorMsg = '';
    try {
      await supabaseService.resendConfirmation(email);
      infoMsg = `Novo e-mail de confirmação enviado para ${email.trim()}! Verifique sua caixa de entrada e a pasta de spam.`;
      startResendCooldown(45);
      reactMascot('happy', 'connected');
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      reactMascot('glitch', 'glitch');
    } finally {
      busy = false;
    }
  }

  async function handleResendRecovery() {
    if (busy || resendCooldown > 0 || !email.trim()) return;
    busy = true;
    errorMsg = '';
    try {
      await supabaseService.resetPassword(email);
      infoMsg = `Novo código de recuperação enviado para ${email.trim()}!`;
      startResendCooldown(45);
      reactMascot('happy', 'connected');
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      reactMascot('glitch', 'glitch');
    } finally {
      busy = false;
    }
  }

  async function togglePinnedPref(checked: boolean) {
    updatePrefs((p) => {
      p.pinned = checked;
    });
    reactMascot('wink', checked ? 'pin' : 'unpin');
    if (tauriService.isNative) {
      await tauriService.setAlwaysOnTop(checked).catch(() => {});
    }
  }

  function handleNameInput(value: string) {
    updatePrefs((p) => {
      p.name = value;
    });
    scheduleSectorLookup(value);
  }

  function finishPreferences() {
    completeOnboardingPreferences(resolvedSector || 'producao');
  }

  function returnToApp() {
    onboardingStage.set('done');
    Sound.play('navigate');
  }
</script>

{#if $onboardingStage !== 'done'}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions -->
  <section
    id="onboarding-screen"
    class={[
      'onboarding-screen',
      $onboardingStage === 'welcome' && introPhase !== 'ready' && 'is-splash',
      $onboardingStage === 'welcome' && `phase-${introPhase}`
    ]}
    aria-label={$onboardingStage === 'welcome' ? 'Tela de abertura do Janus' : 'Customização inicial do Janus'}
    onclick={skipSplash}
  >
    {#if $onboardingStage === 'welcome'}
      <div class="portal-aura" aria-hidden="true"></div>
      <div class="onboarding-card">
        <div class={['onboarding-hero', introPhase !== 'ready' ? 'hero-splash' : 'hero-settled']}>
          <div class={['onboarding-mascot-wrap', introPhase !== 'portal' && 'emerged']}>
            <div class="mascot-halo" aria-hidden="true"></div>
            <MascotCanvas />
          </div>
          <div
            class={['onboarding-logo-wrap', (introPhase === 'logo' || introPhase === 'ready') && 'shown']}
            title="Clique para reproduzir a animação"
          >
            <canvas
              bind:this={logoCanvas}
              id="welcome-logo"
              aria-label="Janus animado"
              onclick={() => {
                botEngine.greet(3.6);
                Sound.play('wave');
              }}
            ></canvas>
          </div>
          <p class={['onboarding-tagline', introPhase === 'ready' && 'shown']}>GI Geotecnologia</p>
        </div>

        <div class={['onboarding-reveal', introPhase === 'ready' && 'visible']}>
          {#if view === 'choice'}
            <div class="onboarding-choices">
              <p class="choice-heading">Como deseja acessar?</p>

              <button
                id="choose-supabase-login"
                type="button"
                class="choice-card choice-primary"
                onclick={() => {
                  switchAuthView('login');
                  reactMascot('curious');
                }}
              >
                <span class="choice-sweep" aria-hidden="true"></span>
                <span class="choice-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
                  </svg>
                </span>
                <span class="choice-copy">
                  <strong>Fazer Login</strong>
                </span>
                <span class="choice-arrow" aria-hidden="true">→</span>
              </button>

              <button
                id="choose-local-account"
                type="button"
                class="choice-card"
                onclick={chooseLocal}
              >
                <span class="choice-sweep" aria-hidden="true"></span>
                <span class="choice-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="4" width="18" height="12" rx="2" />
                    <path d="M8 20h8M12 16v4" />
                  </svg>
                </span>
                <span class="choice-copy">
                  <strong>Conta Local</strong>
                </span>
                <span class="choice-arrow" aria-hidden="true">→</span>
              </button>

              {#if $prefs.onboardingCompleted}
                <Button variant="ghost" style="width:100%;margin-top:2px;" onclick={returnToApp}>
                  ← Voltar ao Janus
                </Button>
              {/if}
            </div>
          {:else}
            <form class="auth-form" onsubmit={handleAuthSubmit}>
              {#if view === 'confirm'}
                <div class="reset-header">
                  <strong>Confirmar e-mail</strong>
                  <small>Digite o código de 6 dígitos enviado para <b>{email || 'seu e-mail'}</b>.</small>
                </div>
              {:else if view === 'reset'}
                <div class="reset-header">
                  <strong>Recuperar senha</strong>
                  <small>
                    {resetStep === 'request'
                      ? 'Informe seu e-mail para receber o código de redefinição.'
                      : `Informe o código recebido em ${email.trim() || 'seu e-mail'} e escolha sua nova senha.`}
                  </small>
                </div>
              {:else}
                <div class="auth-mode-tabs" role="tablist" aria-label="Modo de login">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'login'}
                    class={[view === 'login' && 'active']}
                    onclick={() => switchAuthView('login')}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'signup'}
                    class={[view === 'signup' && 'active']}
                    onclick={() => switchAuthView('signup')}
                  >
                    Criar conta
                  </button>
                </div>
              {/if}

              {#if !supabaseService.isConfigured}
                <p class="auth-notice" role="status">
                  Serviço de login indisponível neste build. Você pode continuar com Conta Local.
                </p>
              {/if}

              {#if view === 'signup'}
                <label class="field-label" style="margin-top:4px;" for="auth-name">NOME DE EXIBIÇÃO (OPCIONAL)</label>
                <input
                  id="auth-name"
                  type="text"
                  maxlength="100"
                  autocomplete="name"
                  placeholder="Como o Janus deve chamar você"
                  bind:value={displayName}
                />
              {/if}

              <label class="field-label" style="margin-top:6px;" for="auth-email">E-MAIL</label>
              <input
                id="auth-email"
                type="email"
                required
                autocomplete="email"
                placeholder="nome@empresa.com"
                bind:value={email}
              />

              {#if view === 'confirm' || (view === 'reset' && resetStep === 'verify')}
                <label class="field-label" style="margin-top:6px;" for="auth-otp">CÓDIGO DE 6 DÍGITOS</label>
                <input
                  id="auth-otp"
                  type="text"
                  inputmode="numeric"
                  maxlength="8"
                  required
                  autocomplete="one-time-code"
                  placeholder="000000"
                  class="otp-input"
                  bind:value={otpCode}
                />
              {/if}

              {#if view === 'login' || view === 'signup' || (view === 'reset' && resetStep === 'verify')}
                <div class="password-label-row">
                  <label class="field-label" style="margin:0;" for="auth-password">
                    {view === 'reset' ? 'NOVA SENHA' : 'SENHA'}
                  </label>
                  {#if view === 'login'}
                    <button
                      id="auth-forgot-link"
                      type="button"
                      class="inline-link"
                      onclick={() => switchAuthView('reset')}
                    >
                      Esqueci minha senha
                    </button>
                  {/if}
                </div>
                <div class="password-input-wrap">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minlength="6"
                    autocomplete={view === 'login' ? 'current-password' : 'new-password'}
                    placeholder="Mínimo 6 caracteres"
                    bind:value={password}
                  />
                  <button
                    type="button"
                    class="password-eye"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    onclick={() => {
                      showPassword = !showPassword;
                    }}
                  >
                    {showPassword ? 'Ocultar' : 'Ver'}
                  </button>
                </div>
              {/if}

              {#if view === 'signup' || (view === 'reset' && resetStep === 'verify')}
                <label class="field-label" style="margin-top:6px;" for="auth-confirm-password">
                  {view === 'reset' ? 'CONFIRMAR NOVA SENHA' : 'CONFIRMAR SENHA'}
                </label>
                <div class="password-input-wrap">
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minlength="6"
                    autocomplete="new-password"
                    placeholder="Repita a senha"
                    class={[passwordMismatch && 'input-invalid', passwordsMatch && 'input-valid']}
                    bind:value={confirmPassword}
                  />
                </div>
                {#if passwordsTyped}
                  <p class={['password-match-hint', passwordsMatch ? 'ok' : 'bad']} role="status">
                    {passwordsMatch ? '✓ As senhas coincidem' : '✗ As senhas não coincidem'}
                  </p>
                {/if}
              {/if}

              {#if errorMsg}
                <p class="auth-error" role="alert">{errorMsg}</p>
              {/if}

              {#if infoMsg}
                <p class="auth-success" role="status">{infoMsg}</p>
              {/if}

              {#if canConfirmNow}
                <button
                  type="button"
                  class="inline-link"
                  style="align-self:flex-start;margin-top:4px;"
                  onclick={() => switchAuthView('confirm')}
                >
                  Inserir código de confirmação / Reenviar e-mail →
                </button>
              {/if}

              {#if view === 'confirm'}
                <div class="confirm-helper-row">
                  <button
                    type="button"
                    class="inline-link"
                    disabled={busy || resendCooldown > 0}
                    onclick={() => void handleResendConfirmation()}
                  >
                    {resendCooldown > 0
                      ? `Reenviar confirmação (${resendCooldown}s)`
                      : 'Reenviar e-mail de confirmação'}
                  </button>
                  <button
                    type="button"
                    class="inline-link"
                    disabled={busy}
                    onclick={() => switchAuthView('login')}
                  >
                    Já confirmei no link → Entrar
                  </button>
                </div>
              {:else if view === 'reset'}
                <div class="confirm-helper-row">
                  {#if resetStep === 'request'}
                    <button
                      type="button"
                      class="inline-link"
                      onclick={() => {
                        resetStep = 'verify';
                        errorMsg = '';
                      }}
                    >
                      Já tenho o código de 6 dígitos
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="inline-link"
                      disabled={busy || resendCooldown > 0}
                      onclick={() => void handleResendRecovery()}
                    >
                      {resendCooldown > 0
                        ? `Reenviar código (${resendCooldown}s)`
                        : 'Reenviar código'}
                    </button>
                  {/if}
                </div>
              {/if}

              <div class="auth-actions">
                <Button
                  id="auth-submit"
                  type="submit"
                  variant="primary"
                  disabled={busy ||
                    !supabaseService.isConfigured ||
                    ((view === 'signup' || (view === 'reset' && resetStep === 'verify')) && passwordMismatch)}
                >
                  {#if busy}
                    Aguarde…
                  {:else if view === 'login'}
                    Entrar no Janus
                  {:else if view === 'signup'}
                    Criar conta
                  {:else if view === 'confirm'}
                    Confirmar código e entrar
                  {:else if resetStep === 'request'}
                    Enviar código de recuperação
                  {:else}
                    Redefinir senha e entrar
                  {/if}
                </Button>
                <div class="auth-secondary-row">
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onclick={() =>
                      switchAuthView(view === 'reset' || view === 'confirm' ? 'login' : 'choice')}
                  >
                    {view === 'reset' || view === 'confirm' ? '← Voltar para entrar' : '← Voltar'}
                  </Button>
                  <Button variant="ghost" disabled={busy} onclick={chooseLocal}>
                    Usar Conta Local
                  </Button>
                </div>
              </div>
            </form>
          {/if}

          <footer class="onboarding-footer">
            <img class="gi-logo onboarding-gi-logo" src="./gi-logo.jpg" alt="GI Geotecnologia" width="38" height="35" decoding="async" />
            <span class="onboarding-version">Janus {APP_VERSION}</span>
          </footer>
        </div>
      </div>
    {:else if $onboardingStage === 'preferences'}
      <div class="onboarding-card onboarding-prefs-card animate-fade-up">
        <div class="prefs-header">
          <span class="prefs-step">CUSTOMIZAÇÃO</span>
          <h2>Deixe o Janus do seu jeito</h2>
        </div>

        <!-- Como devo te chamar? + Setor automático -->
        <div class="prefs-section">
          <label class="field-label" style="margin:0 0 5px;" for="onboarding-display-name">COMO DEVO TE CHAMAR?</label>
          <input
            id="onboarding-display-name"
            type="text"
            maxlength="100"
            placeholder={$systemName || 'Seu nome'}
            value={$prefs.name}
            oninput={(e) => handleNameInput((e.currentTarget as HTMLInputElement).value)}
          />

          <div class="auto-sector-row" role="status">
            <span class="auto-sector-label">Setor</span>
            <strong class="auto-sector-pill">
              {resolvingSector ? 'Identificando…' : resolvedSectorLabel}
            </strong>
          </div>
        </div>

        <!-- Você prefere? -->
        <div class="prefs-section">
          <span class="field-label" style="margin:0 0 4px;">VOCÊ PREFERE?</span>
          <label class="toggle hover-reveal-toggle">
            <span>
              <strong>Mostrar ajudas</strong>
              <small class="hover-hint">Dicas de atalhos e descrições ao passar o mouse.</small>
            </span>
            <input
              id="onboarding-help-toggle"
              type="checkbox"
              checked={$prefs.showHelp}
              onchange={(e) =>
                updatePrefs((p) => {
                  p.showHelp = (e.currentTarget as HTMLInputElement).checked;
                })}
            />
          </label>
          <label class="toggle">
            <span><strong>Personagem animado</strong></span>
            <input
              id="onboarding-mascot-toggle"
              type="checkbox"
              checked={$prefs.assistant}
              onchange={(e) => {
                const checked = (e.currentTarget as HTMLInputElement).checked;
                updatePrefs((p) => {
                  p.assistant = checked;
                });
                void tauriService.setTracking(checked);
                if (checked) reactMascot('wave', 'wave');
              }}
            />
          </label>
          <label class="toggle">
            <span><strong>Sons</strong></span>
            <input
              id="onboarding-sound-toggle"
              type="checkbox"
              checked={$prefs.sound}
              onchange={(e) => {
                const checked = (e.currentTarget as HTMLInputElement).checked;
                updatePrefs((p) => {
                  p.sound = checked;
                });
                if (checked) Sound.play('toggle');
              }}
            />
          </label>
        </div>

        <!-- Como prefere seu Janus? -->
        <div class="prefs-section">
          <span class="field-label" style="margin:0 0 4px;">COMO PREFERE SEU JANUS?</span>

          <label class="toggle">
            <span><strong>Tema escuro</strong></span>
            <input
              id="onboarding-dark-toggle"
              type="checkbox"
              checked={$prefs.theme === 'dark'}
              onchange={(e) => setTheme((e.currentTarget as HTMLInputElement).checked ? 'dark' : 'light')}
            />
          </label>

          <label class="toggle">
            <span><strong>Cantos arredondados</strong></span>
            <input
              id="onboarding-corners-toggle"
              type="checkbox"
              checked={$prefs.corners === 'rounded'}
              onchange={(e) => setCornerMode((e.currentTarget as HTMLInputElement).checked ? 'rounded' : 'square')}
            />
          </label>

          <label class="toggle">
            <span>
              <strong>Painel fixado no topo</strong>
              <small>Mantém o Janus visível sobre outras janelas.</small>
            </span>
            <input
              id="onboarding-pinned-toggle"
              type="checkbox"
              checked={$prefs.pinned}
              onchange={(e) => void togglePinnedPref((e.currentTarget as HTMLInputElement).checked)}
            />
          </label>

          <div class="range-group">
            <label class="range-row" for="onboarding-opacity">
              <span>Opacidade</span>
              <output>{$prefs.opacity}%</output>
            </label>
            <input
              id="onboarding-opacity"
              type="range"
              min="25"
              max="100"
              value={$prefs.opacity}
              oninput={(e) =>
                updatePrefs(
                  (p) => {
                    p.opacity = Number((e.currentTarget as HTMLInputElement).value);
                  },
                  false
                )}
              onchange={() => void savePrefs()}
            />
          </div>

          <div class="font-preset-block">
            <span class="field-label" style="margin:8px 0 5px;">FONTE</span>
            <div class="font-preset-grid" role="radiogroup" aria-label="Escolha a fonte da interface">
              {#each FONT_PRESETS as preset (preset.id)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={$prefs.fontPreset === preset.id}
                  class={['font-preset-card', $prefs.fontPreset === preset.id && 'selected']}
                  onclick={() => setFontPreset(preset.id as FontPreset)}
                >
                  <strong style={`font-family:${preset.family} !important;`}>{preset.label}</strong>
                  <small>{preset.detail}</small>
                </button>
              {/each}
            </div>
          </div>
        </div>

        <div class="prefs-footer-actions">
          <Button
            variant="secondary"
            style="width:auto;white-space:nowrap;flex-shrink:0;"
            onclick={() => {
              onboardingStage.set('welcome');
              view = 'choice';
              introPhase = 'ready';
            }}
          >
            ← Voltar
          </Button>
          <Button id="finish-onboarding" variant="primary" onclick={finishPreferences}>
            Começar a usar o Janus →
          </Button>
        </div>
      </div>
    {/if}
  </section>
{/if}

<style>
  .onboarding-screen {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 12px 16px 20px;
    background: radial-gradient(circle at 50% 18%, rgba(74, 152, 214, 0.16), transparent 64%);
  }

  .onboarding-screen.is-splash {
    overflow: hidden;
    cursor: pointer;
  }

  /* Soft blue portal glow as Janus emerges from inside */
  .portal-aura {
    position: absolute;
    left: 50%;
    top: 38%;
    width: 260px;
    height: 260px;
    transform: translate(-50%, -50%) scale(0.35);
    border-radius: 50%;
    background: radial-gradient(
      circle,
      rgba(90, 174, 238, 0.42) 0%,
      rgba(60, 128, 192, 0.22) 42%,
      rgba(60, 128, 192, 0) 74%
    );
    filter: blur(18px);
    opacity: 0;
    pointer-events: none;
    transition: transform 1.25s cubic-bezier(0.22, 1, 0.36, 1), opacity 1.1s ease;
  }

  .phase-portal .portal-aura {
    opacity: 0.95;
    transform: translate(-50%, -50%) scale(1.18);
  }

  .phase-wave .portal-aura,
  .phase-logo .portal-aura {
    opacity: 0.72;
    transform: translate(-50%, -50%) scale(1.02);
  }

  .phase-ready .portal-aura {
    top: 18%;
    opacity: 0.28;
    transform: translate(-50%, -50%) scale(0.95);
  }

  .onboarding-card {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 400px;
    display: flex;
    flex-direction: column;
    gap: 13px;
    margin: auto;
  }

  .onboarding-prefs-card {
    max-width: 468px;
    gap: 10px;
  }

  .onboarding-hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 4px;
    padding: 4px 0 2px;
    transition: transform 0.85s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease;
    will-change: transform;
  }

  .onboarding-hero.hero-splash {
    transform: translateY(88px) scale(1.12);
  }

  .onboarding-hero.hero-settled {
    transform: translateY(0) scale(1);
  }

  .onboarding-mascot-wrap {
    position: relative;
    display: grid;
    place-items: center;
    margin-bottom: 2px;
    opacity: 0;
    transform: scale(0.42) translateY(14px);
    transition:
      transform 0.9s cubic-bezier(0.22, 1, 0.36, 1),
      opacity 0.65s ease;
  }

  .onboarding-mascot-wrap.emerged {
    opacity: 1;
    transform: scale(1.14) translateY(0);
  }

  .mascot-halo {
    position: absolute;
    inset: -12px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(92, 178, 240, 0.34), rgba(60, 128, 192, 0) 70%);
    pointer-events: none;
    opacity: 0.7;
    animation: janus-halo-breathe 3.6s ease-in-out infinite;
  }

  @keyframes janus-halo-breathe {
    0%, 100% {
      transform: scale(0.95);
      opacity: 0.45;
    }
    50% {
      transform: scale(1.08);
      opacity: 0.78;
    }
  }

  .onboarding-logo-wrap {
    width: 210px;
    height: 70px;
    display: grid;
    place-items: center;
    opacity: 0;
    transform: translateY(-20px) scale(0.92);
    transition:
      opacity 0.75s cubic-bezier(0.22, 1, 0.36, 1),
      transform 0.85s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .onboarding-logo-wrap.shown {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  .onboarding-logo-wrap canvas {
    width: 100%;
    height: auto;
    max-height: 68px;
    object-fit: contain;
    cursor: pointer;
    transition: filter 0.25s ease, transform 0.2s ease;
  }

  .onboarding-logo-wrap canvas:hover {
    transform: scale(1.03);
  }

  :global([data-theme='dark']) .onboarding-logo-wrap canvas {
    filter: invert(1) hue-rotate(180deg) brightness(1.16) contrast(1.06);
  }

  .onboarding-tagline {
    margin: 2px 0 0;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-secondary);
    letter-spacing: 0.04em;
    opacity: 0;
    transform: translateY(8px);
    transition: opacity 0.5s ease 0.1s, transform 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.1s;
  }

  .onboarding-tagline.shown {
    opacity: 1;
    transform: translateY(0);
  }

  .onboarding-reveal {
    display: flex;
    flex-direction: column;
    gap: 14px;
    opacity: 0;
    transform: translateY(22px);
    pointer-events: none;
    transition: opacity 0.52s ease 0.15s, transform 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.12s;
  }

  .onboarding-reveal.visible {
    opacity: 1;
    transform: translateY(0);
    pointer-events: auto;
  }

  .choice-heading {
    margin: 0 0 4px;
    text-align: center;
    font-size: 11.5px;
    color: var(--ink-secondary);
    font-weight: 600;
  }

  .onboarding-choices {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .choice-card {
    position: relative;
    overflow: hidden;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    padding: 13px 15px;
    border-radius: var(--radius-md);
    border: 1.5px solid var(--border-card);
    background: var(--surface-card-strong);
    color: var(--ink-primary);
    box-shadow: 0 2px 8px rgba(10, 22, 32, 0.07);
    transition:
      transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
      border-color 0.22s ease,
      color 0.24s ease,
      box-shadow 0.24s ease;
  }

  /* Smooth left-to-right sweep animation on hover */
  .choice-sweep {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, rgba(60, 98, 124, 0.16), rgba(105, 166, 207, 0.22));
    transform: scaleX(0);
    transform-origin: left center;
    transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
    z-index: 0;
  }

  .choice-card:hover .choice-sweep,
  .choice-card:focus-visible .choice-sweep {
    transform: scaleX(1);
  }

  .choice-card > :not(.choice-sweep) {
    position: relative;
    z-index: 1;
  }

  .choice-card:hover {
    transform: translateY(-1px);
    border-color: var(--border-accent);
    box-shadow: 0 6px 16px rgba(10, 22, 32, 0.12);
  }

  .choice-card.choice-primary {
    background: linear-gradient(135deg, #3c627c, #2d4e66);
    border-color: #29485d;
    color: #ffffff;
  }

  .choice-card.choice-primary .choice-sweep {
    background: linear-gradient(90deg, rgba(114, 186, 235, 0.28), rgba(255, 255, 255, 0.14));
  }

  .choice-card.choice-primary .choice-icon {
    background: rgba(255, 255, 255, 0.16);
    color: #ffffff;
  }

  .choice-icon {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .choice-card:hover .choice-icon {
    transform: scale(1.06);
  }

  .choice-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }

  .choice-copy strong {
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .choice-arrow {
    font-size: 15px;
    font-weight: 700;
    opacity: 0.72;
    transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
  }

  .choice-card:hover .choice-arrow {
    transform: translateX(4px);
    opacity: 1;
  }

  /* Auth form */
  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    background: var(--surface-card);
    border: 1px solid var(--border-card);
    border-radius: var(--radius-lg);
    padding: 13px;
  }

  .auth-mode-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
    background: var(--surface-muted);
    padding: 3px;
    border-radius: var(--radius-sm);
    margin-bottom: 4px;
  }

  .auth-mode-tabs button {
    font-size: 11px;
    font-weight: 600;
    padding: 6px 8px;
    border-radius: var(--radius-xs);
    color: var(--ink-muted);
    transition: background 0.15s ease, color 0.15s ease;
  }

  .auth-mode-tabs button.active {
    background: var(--surface-card-strong);
    color: var(--accent);
    box-shadow: 0 1px 3px rgba(10, 22, 32, 0.1);
  }

  .reset-header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 4px;
  }

  .reset-header strong {
    font-size: 12.5px;
    color: var(--ink-primary);
  }

  .reset-header small {
    font-size: 10px;
    color: var(--ink-muted);
    line-height: 1.4;
  }

  .otp-input {
    letter-spacing: 0.34em;
    font-size: 15px !important;
    font-weight: 700;
    text-align: center;
  }

  .password-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 6px;
  }

  .inline-link {
    font-size: 10px;
    font-weight: 600;
    color: var(--accent);
    padding: 2px 4px;
    border-radius: var(--radius-xs);
  }

  .inline-link:hover:not(:disabled) {
    background: var(--accent-soft);
  }

  .inline-link:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .confirm-helper-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 4px;
  }

  .password-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .password-input-wrap input {
    padding-right: 60px;
  }

  .input-invalid {
    border-color: var(--danger) !important;
  }

  .input-valid {
    border-color: var(--success) !important;
  }

  .password-match-hint {
    margin: 2px 0 0;
    font-size: 10px;
    font-weight: 600;
  }

  .password-match-hint.ok {
    color: var(--success);
  }

  .password-match-hint.bad {
    color: var(--danger);
  }

  .password-eye {
    position: absolute;
    right: 6px;
    font-size: 9.5px;
    font-weight: 650;
    color: var(--accent);
    padding: 3px 6px;
    border-radius: var(--radius-xs);
    background: var(--surface-control);
  }

  .password-eye:hover {
    background: var(--surface-control-hover);
  }

  .auth-error {
    margin: 5px 0 0;
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: var(--danger-bg);
    color: var(--danger);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .auth-success {
    margin: 5px 0 0;
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: rgba(60, 110, 89, 0.16);
    color: var(--success);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .auth-notice {
    margin: 2px 0 4px;
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 10px;
    line-height: 1.4;
  }

  .auth-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
  }

  .auth-secondary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .onboarding-footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding-top: 8px;
    color: var(--ink-muted);
  }

  .onboarding-gi-logo {
    width: 38px;
    height: 35px;
  }

  .onboarding-version {
    font-size: 9.5px;
    letter-spacing: 0.03em;
    color: var(--ink-muted);
  }

  /* Preferences / Customization step */
  .prefs-header {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .prefs-step {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.09em;
    color: var(--accent);
  }

  .prefs-header h2 {
    margin: 0;
    font-size: 15px;
    color: var(--ink-primary);
  }

  .prefs-section {
    background: var(--surface-card);
    border: 1px solid var(--border-card);
    border-radius: var(--radius-md);
    padding: 11px 12px;
  }

  .auto-sector-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
    padding-top: 9px;
    border-top: 1px solid var(--border-subtle);
  }

  .auto-sector-label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-secondary);
  }

  .auto-sector-pill {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 3px 9px;
    border-radius: var(--radius-pill);
  }

  /* Smooth hover-reveal description for "Mostrar ajudas" */
  .hover-reveal-toggle .hover-hint {
    display: block;
    max-height: 0;
    opacity: 0;
    overflow: hidden;
    margin-top: 0;
    transition: max-height 0.24s ease, opacity 0.2s ease, margin-top 0.2s ease;
  }

  .hover-reveal-toggle:hover .hover-hint,
  .hover-reveal-toggle:focus-within .hover-hint {
    max-height: 44px;
    opacity: 1;
    margin-top: 3px;
  }

  .range-group {
    padding: 8px 0 4px;
  }

  .range-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: var(--ink-secondary);
    margin-bottom: 4px;
  }

  .font-preset-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .font-preset-card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    padding: 9px 10px;
    border-radius: var(--radius-sm);
    border: 1.5px solid var(--border-card);
    background: var(--surface-card-strong);
    transition: border-color 0.16s ease, background 0.16s ease, transform 0.14s ease;
  }

  .font-preset-card:hover {
    border-color: var(--border-accent);
    transform: translateY(-1px);
  }

  .font-preset-card strong {
    font-size: 11px;
    color: var(--ink-primary);
  }

  .font-preset-card small {
    font-size: 9px;
    color: var(--ink-muted);
    line-height: 1.35;
  }

  .font-preset-card.selected {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .prefs-footer-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-top: 2px;
  }

  @media (max-width: 380px) {
    .font-preset-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .portal-aura,
    .mascot-halo,
    .onboarding-hero,
    .onboarding-mascot-wrap,
    .onboarding-logo-wrap,
    .onboarding-tagline,
    .onboarding-reveal,
    .choice-sweep {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
