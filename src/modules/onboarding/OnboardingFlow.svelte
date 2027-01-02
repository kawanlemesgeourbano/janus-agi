<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import MascotCanvas from '../avatar/MascotCanvas.svelte';
  import { BotEngine } from '../avatar/avatar';
  import { setupLogo, type LogoController } from '../avatar/logo';
  import Button from '../../components/common/Button.svelte';
  import {
    APP_VERSION,
    FONT_PRESETS,
    type FontPreset,
    type SectorId
  } from '../../app/config';
  import { supabaseService } from '../../services/supabase';
  import { tauriService } from '../../services/tauri';
  import {
    activeModal,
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
  type IntroPhase = 'aurora' | 'wave' | 'logo' | 'ready';
  type PrefStep = 'name' | 'greeting' | 'visual' | 'extras';

  const FEMININE_NON_A = new Set([
    'alice', 'astrid', 'beatriz', 'bibi', 'carol', 'caroline', 'caren', 'carmen',
    'chloe', 'cibele', 'clair', 'clarice', 'dani', 'daniele', 'danielle', 'denise',
    'edith', 'elaine', 'ellen', 'ester', 'esther', 'eunice', 'evelyn', 'gabi',
    'gisele', 'giselle', 'helen', 'ingrid', 'iris', 'isabel', 'izabel', 'ivone',
    'janice', 'jasmin', 'joice', 'joyce', 'judith', 'karen', 'karol', 'kellen',
    'kelly', 'kely', 'lais', 'lilian', 'lizi', 'lulu', 'mabel', 'maite', 'malu',
    'mari', 'michele', 'michelle', 'mirelle', 'miriam', 'nair', 'naomi', 'nicole',
    'noemi', 'raquel', 'ruth', 'simone', 'solange', 'suelen', 'sueli', 'suellen',
    'suely', 'tati', 'thais', 'vivi', 'vivian', 'yasmin', 'zoe'
  ]);

  const MASCULINE_ENDING_A = new Set([
    'caua', 'djalma', 'elias', 'isaias', 'joshua', 'kawa', 'luca', 'lucas',
    'matias', 'nicolas', 'ubirajara', 'ventura', 'zacarias'
  ]);

  function isFeminineName(fullName: string): boolean {
    const first = fullName
      .trim()
      .split(/\s+/)[0]
      ?.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (!first) return false;
    if (FEMININE_NON_A.has(first)) return true;
    if (MASCULINE_ENDING_A.has(first)) return false;
    return first.endsWith('a');
  }

  let logoCanvas: HTMLCanvasElement | undefined = $state();
  let easterCanvas: HTMLCanvasElement | undefined = $state();
  let logoCtrl: LogoController | null = null;
  let introPhase = $state<IntroPhase>('aurora');
  let view = $state<AuthView>('choice');
  let prefStep = $state<PrefStep>('name');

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
  let arrowHover = $state(false);
  let easterEggActive = $state(false);
  let exitingWelcome = $state(false);
  let greetingExiting = $state(false);

  let fontTipVisible = $state(false);
  let fontTipTimer = 0;
  let introTimers: number[] = [];
  let logoLoopTimer = 0;
  let easterEggTimer = 0;
  let easterEggHideTimer = 0;
  let easterRaf = 0;
  let idleEmoteTimer = 0;
  let greetingTimer = 0;
  let greetingFadeTimer = 0;
  let welcomeExitTimer = 0;
  let cooldownInterval = 0;
  let sectorLookupTimer = 0;
  let sectorLookupSeq = 0;
  let passwordReactedReady = false;

  let effectiveName = $derived(($prefs.name || $authUser?.displayName || $systemName || '').trim());
  let shortUserName = $derived(effectiveName ? effectiveName.split(/\s+/).slice(0, 2).join(' ') : '');
  let oiSpeech = $derived(shortUserName ? `Oi, ${shortUserName}!` : 'Oi!');
  let welcomeSalutation = $derived(
    shortUserName
      ? `${isFeminineName(effectiveName) ? 'Bem-vinda' : 'Bem-vindo'} ao Janus!`
      : 'Boas-vindas ao Janus!'
  );

  let passwordsTyped = $derived(password.length > 0 && confirmPassword.length > 0);
  let passwordsMatch = $derived(password.length >= 6 && password === confirmPassword);
  let passwordMismatch = $derived(confirmPassword.length > 0 && password !== confirmPassword);

  function clearIntroTimers() {
    for (const id of introTimers) window.clearTimeout(id);
    introTimers = [];
  }

  async function initLogoCanvas(autoPlay = false) {
    if (!logoCanvas) return;
    try {
      logoCtrl = await setupLogo(logoCanvas, { autoPlay, speed: 0.56 });
    } catch {
      logoCtrl = null;
    }
  }

  function startLogoLoop() {
    window.clearInterval(logoLoopTimer);
    logoCtrl?.play();
    logoLoopTimer = window.setInterval(() => {
      if ($onboardingStage === 'welcome' && !document.hidden) {
        logoCtrl?.play();
      }
    }, 14500);
  }

  function scheduleEasterEgg() {
    window.clearTimeout(easterEggTimer);
    window.clearTimeout(easterEggHideTimer);
    cancelAnimationFrame(easterRaf);
    easterEggActive = false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    easterEggTimer = window.setTimeout(() => {
      if ($onboardingStage === 'welcome' && view === 'choice') {
        triggerEasterEggWalk();
      }
    }, 60000);
  }

  function triggerEasterEggWalk() {
    easterEggActive = true;
    Sound.play('easterEgg');
    const runner = new BotEngine();
    runner.greet(9.5);
    runner.lookX = 0.35;
    runner.lookY = -0.25;
    let last = performance.now();
    const tick = (now: number) => {
      if (!easterEggActive) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      runner.update(dt);
      const ctx = easterCanvas?.getContext('2d');
      if (ctx && easterCanvas) {
        ctx.clearRect(0, 0, easterCanvas.width, easterCanvas.height);
        runner.draw(ctx, easterCanvas.width, easterCanvas.height);
      }
      easterRaf = requestAnimationFrame(tick);
    };
    requestAnimationFrame((t) => {
      last = t;
      easterRaf = requestAnimationFrame(tick);
    });
    easterEggHideTimer = window.setTimeout(() => {
      easterEggActive = false;
      cancelAnimationFrame(easterRaf);
    }, 9200);
  }

  function startIdleLoginEmotes() {
    window.clearInterval(idleEmoteTimer);
    idleEmoteTimer = window.setInterval(() => {
      if ($onboardingStage === 'welcome' && view !== 'choice' && !busy && !document.hidden) {
        const pool = ['curious', 'wink', 'happy', 'idea'];
        botEngine.triggerEmote(pool[Math.floor(Math.random() * pool.length)]);
      }
    }, 11000);
  }

  function startSplash() {
    clearIntroTimers();
    Sound.play('startup');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      introPhase = 'ready';
      botEngine.greet(5.5);
      return;
    }
    introPhase = 'aurora';
    introTimers.push(
      window.setTimeout(() => {
        introPhase = 'wave';
        botEngine.greet(5.8);
        Sound.play('wave');
      }, 1100),
      window.setTimeout(() => {
        introPhase = 'logo';
        startLogoLoop();
      }, 3150),
      window.setTimeout(() => {
        introPhase = 'ready';
      }, 5100)
    );
  }

  function skipSplash() {
    if (introPhase !== 'ready') {
      clearIntroTimers();
      introPhase = 'ready';
      startLogoLoop();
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
      return;
    }
    const clean = rawName.trim();
    if (!clean) {
      resolvedSector = 'producao';
      return;
    }
    const seq = ++sectorLookupSeq;
    sectorLookupTimer = window.setTimeout(async () => {
      const found = await supabaseService.lookupSectorByName(clean);
      if (seq === sectorLookupSeq) {
        resolvedSector = found;
      }
    }, 240);
  }

  let prevStage = '';
  $effect(() => {
    const stage = $onboardingStage;
    if (stage === 'welcome') {
      exitingWelcome = false;
      errorMsg = '';
      infoMsg = '';
      canConfirmNow = false;
      if (logoCanvas && !logoCtrl) {
        void initLogoCanvas(false);
      }
      if (prevStage && prevStage !== 'welcome') {
        view = 'choice';
        startSplash();
        scheduleEasterEgg();
      }
    } else if (stage === 'preferences') {
      exitingWelcome = false;
      window.clearTimeout(easterEggTimer);
      easterEggActive = false;
      if (prevStage !== 'preferences') {
        prefStep = 'name';
        fontTipVisible = false;
        botEngine.triggerEmote('curious');
        Sound.play('softAppear');
      }
      const defaultName = ($prefs.name || $authUser?.displayName || $systemName || '').trim();
      if (!$prefs.name && defaultName) {
        updatePrefs((p) => {
          p.name = defaultName.slice(0, 100);
        });
      }
      scheduleSectorLookup(defaultName);
    }
    prevStage = stage;
  });

  onMount(() => {
    void initLogoCanvas(false);
    startSplash();
    scheduleEasterEgg();
    startIdleLoginEmotes();
  });

  onDestroy(() => {
    clearIntroTimers();
    window.clearInterval(logoLoopTimer);
    window.clearTimeout(easterEggTimer);
    window.clearTimeout(easterEggHideTimer);
    cancelAnimationFrame(easterRaf);
    window.clearInterval(idleEmoteTimer);
    window.clearTimeout(greetingTimer);
    window.clearTimeout(greetingFadeTimer);
    window.clearTimeout(welcomeExitTimer);
    window.clearTimeout(fontTipTimer);
    window.clearInterval(cooldownInterval);
    window.clearTimeout(sectorLookupTimer);
    document.documentElement.dataset.font = $prefs.fontPreset;
    logoCtrl?.stop();
  });

  function transitionAfterAccess(commit: () => void) {
    if (exitingWelcome) return;
    window.clearTimeout(welcomeExitTimer);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      commit();
      return;
    }
    exitingWelcome = true;
    botEngine.triggerEmote('happy');
    Sound.play('softAppear');
    welcomeExitTimer = window.setTimeout(() => {
      exitingWelcome = false;
      commit();
    }, 620);
  }

  function switchAuthView(next: AuthView) {
    skipSplash();
    view = next;
    errorMsg = '';
    infoMsg = '';
    canConfirmNow = false;
    passwordReactedReady = false;
    if (next === 'choice') {
      scheduleEasterEgg();
    } else {
      window.clearTimeout(easterEggTimer);
      easterEggActive = false;
    }
    if (next === 'reset') {
      resetStep = 'request';
      otpCode = '';
      password = '';
      confirmPassword = '';
    } else if (next === 'confirm') {
      otpCode = '';
    } else if (next === 'login' || next === 'signup') {
      confirmPassword = '';
      botEngine.triggerEmote(next === 'signup' ? 'idea' : 'happy');
    }
    Sound.play('navigate');
  }

  function chooseLocal() {
    if (exitingWelcome) return;
    skipSplash();
    errorMsg = '';
    infoMsg = '';
    transitionAfterAccess(() => {
      startLocalAccount();
    });
  }

  function handlePasswordInput(val: string) {
    password = val;
    if (val.length > 0 && val.length < 6) {
      passwordReactedReady = false;
      botEngine.triggerEmote(showPassword ? 'curious' : 'shy');
    } else if (val.length >= 6 && !passwordReactedReady) {
      passwordReactedReady = true;
      reactMascot('proud', 'wink');
    }
  }

  function handlePasswordBlur() {
    if (password.length >= 6) {
      botEngine.triggerEmote('happy');
    }
  }

  function handleConfirmPasswordInput(val: string) {
    confirmPassword = val;
    if (val.length >= 6 && val === password) {
      reactMascot('celebrate', 'happy');
    } else if (val.length >= password.length && val !== password) {
      botEngine.triggerEmote('concerned');
    }
  }

  function advanceFromName() {
    window.clearTimeout(greetingTimer);
    window.clearTimeout(greetingFadeTimer);
    greetingExiting = false;
    prefStep = 'greeting';
    botEngine.greet(9.2);
    Sound.play('greet');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      greetingTimer = window.setTimeout(() => {
        if (prefStep === 'greeting') {
          prefStep = 'visual';
          Sound.play('softAppear');
        }
      }, 2200);
      return;
    }
    greetingFadeTimer = window.setTimeout(() => {
      if (prefStep === 'greeting') {
        greetingExiting = true;
      }
    }, 8100);
    greetingTimer = window.setTimeout(() => {
      if (prefStep === 'greeting') {
        greetingExiting = false;
        prefStep = 'visual';
        Sound.play('softAppear');
      }
    }, 8800);
  }

  function advanceFromGreeting() {
    window.clearTimeout(greetingTimer);
    window.clearTimeout(greetingFadeTimer);
    greetingExiting = false;
    prefStep = 'visual';
    Sound.play('softAppear');
  }

  function previewFont(presetId: FontPreset) {
    document.documentElement.dataset.font = presetId;
  }

  function restorePreviewFont() {
    document.documentElement.dataset.font = $prefs.fontPreset;
  }

  function chooseFontPreset(presetId: FontPreset) {
    const changed = $prefs.fontPreset !== presetId;
    setFontPreset(presetId);
    if (changed) {
      fontTipVisible = true;
      window.clearTimeout(fontTipTimer);
      fontTipTimer = window.setTimeout(() => {
        fontTipVisible = false;
      }, 5200);
    }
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
        transitionAfterAccess(() => completeSupabaseAuth(user));
      } else if (view === 'signup') {
        const res = await supabaseService.signUpWithEmail(email, password);
        password = '';
        confirmPassword = '';
        if (res.needsConfirmation) {
          view = 'confirm';
          otpCode = '';
          infoMsg = `Enviamos a confirmação para ${email.trim()}. Digite o código de 6 dígitos abaixo ou confirme pelo e-mail.`;
          startResendCooldown(30);
          reactMascot('happy', 'connected');
        } else if (res.user) {
          const confirmedUser = res.user;
          transitionAfterAccess(() => completeSupabaseAuth(confirmedUser));
        }
      } else if (view === 'confirm') {
        const user = await supabaseService.verifySignupOtp(email, otpCode);
        otpCode = '';
        transitionAfterAccess(() => completeSupabaseAuth(user));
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
          transitionAfterAccess(() => completeSupabaseAuth(user));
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
    restorePreviewFont();
    completeOnboardingPreferences(resolvedSector || 'producao');
  }

  function openAboutInfo(e: MouseEvent) {
    e.stopPropagation();
    activeModal.set('about');
    reactMascot('proud', 'navigate');
  }
</script>

{#if $onboardingStage !== 'done'}
  <section
    id="onboarding-screen"
    class={[
      'onboarding-screen',
      $onboardingStage === 'welcome' && introPhase !== 'ready' && 'is-splash',
      $onboardingStage === 'welcome' && `phase-${introPhase}`
    ]}
    aria-label={$onboardingStage === 'welcome' ? 'Tela de abertura do Janus' : 'Customização inicial do Janus'}
    onpointerdown={() => {
      if ($onboardingStage === 'welcome' && introPhase !== 'ready') skipSplash();
    }}
  >
    {#if $onboardingStage === 'welcome'}
      <!-- Layered modern blue left-to-right sweeping aurora -->
      <div class={['aurora-stage', exitingWelcome && 'is-exiting']} aria-hidden="true">
        <div class="aurora-wave aurora-wave-1"></div>
        <div class="aurora-wave aurora-wave-2"></div>
        <div class="aurora-ring"></div>
      </div>

      <!-- 1-minute Easter Egg: mini Janus strolling along the bottom waving -->
      {#if easterEggActive && !exitingWelcome}
        <div class="easter-egg-track" aria-hidden="true">
          <div class="easter-egg-walker">
            <canvas bind:this={easterCanvas} width="96" height="96"></canvas>
          </div>
        </div>
      {/if}

      <div class={['welcome-layout', exitingWelcome && 'is-exiting']}>
        <div class={['onboarding-card', view !== 'choice' && 'is-auth-card']}>
          <div class={['onboarding-hero', introPhase !== 'ready' ? 'hero-splash' : 'hero-settled', view !== 'choice' && 'hero-compact']}>
            <div class={['onboarding-mascot-wrap', introPhase !== 'aurora' && 'emerged']}>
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
                  botEngine.greet(5.0);
                  logoCtrl?.play();
                  Sound.play('wave');
                }}
              ></canvas>
            </div>
            {#if view === 'choice'}
              <p class={['onboarding-tagline', introPhase === 'ready' && 'shown']}>
                Assistente de Geoprocessamento e Cadastro Imobiliário
              </p>
            {/if}
          </div>

          <div class={['onboarding-reveal', introPhase === 'ready' && 'visible']}>
            {#if view === 'choice'}
              <div class="onboarding-choices">
                <h2 class="welcome-greeting-heading">Boas-vindas!</h2>

                <button
                  id="choose-access-janus"
                  type="button"
                  class={['access-hero-btn', arrowHover && 'arrow-hot']}
                  onclick={() => {
                    switchAuthView('login');
                    reactMascot('happy');
                  }}
                >
                  <span class="choice-sweep" aria-hidden="true"></span>
                  <span class="access-btn-label">Acessar</span>
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <span
                    class="access-arrow-badge"
                    aria-hidden="true"
                    onmouseenter={() => (arrowHover = true)}
                    onmouseleave={() => (arrowHover = false)}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                </button>
              </div>
            {:else}
              {#key view}
                <form class="auth-form auth-step-enter" onsubmit={handleAuthSubmit}>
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
                    <div class="auth-mode-tabs" role="tablist" aria-label="Modo de acesso">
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
                      Serviço online indisponível neste build. Clique em Acessar sem criar conta para continuar.
                    </p>
                  {/if}

                  <div class="auth-field auth-stagger-2">
                    <label class="field-label" style="margin-top:6px;" for="auth-email">E-MAIL</label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autocomplete="email"
                      placeholder="nome@empresa.com"
                      onfocus={() => botEngine.triggerEmote('curious')}
                      bind:value={email}
                    />
                  </div>

                  {#if view === 'confirm' || (view === 'reset' && resetStep === 'verify')}
                    <div class="auth-field auth-stagger-2">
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
                    </div>
                  {/if}

                  {#if view === 'login' || view === 'signup' || (view === 'reset' && resetStep === 'verify')}
                    <div class="auth-field auth-stagger-3">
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
                          value={password}
                          onfocus={() => botEngine.triggerEmote(showPassword ? 'curious' : 'shy')}
                          oninput={(e) => handlePasswordInput((e.currentTarget as HTMLInputElement).value)}
                          onblur={handlePasswordBlur}
                        />
                        <button
                          type="button"
                          class="password-eye"
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          onclick={() => {
                            showPassword = !showPassword;
                            reactMascot(showPassword ? 'surprised' : 'wink', 'toggle');
                          }}
                        >
                          {showPassword ? 'Ocultar' : 'Ver'}
                        </button>
                      </div>
                    </div>
                  {/if}

                  {#if view === 'signup' || (view === 'reset' && resetStep === 'verify')}
                    <div class="auth-field auth-stagger-4">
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
                          value={confirmPassword}
                          oninput={(e) => handleConfirmPasswordInput((e.currentTarget as HTMLInputElement).value)}
                        />
                      </div>
                      {#if passwordsTyped}
                        <p class={['password-match-hint', passwordsMatch ? 'ok' : 'bad']} role="status">
                          {passwordsMatch ? '✓ As senhas coincidem' : '✗ As senhas não coincidem'}
                        </p>
                      {/if}
                    </div>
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

                    {#if view === 'login' || view === 'signup'}
                      <button
                        id="choose-local-account"
                        type="button"
                        class="local-account-banner"
                        disabled={busy || exitingWelcome}
                        onclick={chooseLocal}
                      >
                        <span>Acessar sem criar conta</span>
                      </button>
                    {:else if view === 'reset' || view === 'confirm'}
                      <div class="auth-secondary-row">
                        <Button
                          variant="ghost"
                          disabled={busy || exitingWelcome}
                          onclick={() => switchAuthView('login')}
                        >
                          ← Voltar para entrar
                        </Button>
                        <Button variant="ghost" disabled={busy || exitingWelcome} onclick={chooseLocal}>
                          Acessar sem criar conta
                        </Button>
                      </div>
                    {/if}
                  </div>
                </form>
              {/key}
            {/if}
          </div>
        </div>

        <footer class={['onboarding-bottom-bar', introPhase === 'ready' && 'visible']}>
          <span class="footer-spacer" aria-hidden="true"></span>
          <img class="gi-logo" src="./gi-logo.png" alt="GI Geotecnologia" width="38" height="34" decoding="async" />
          <button
            type="button"
            class="release-button onboarding-version"
            aria-label={`Sobre o Janus ${APP_VERSION}`}
            onclick={openAboutInfo}
          >
            Janus {APP_VERSION}
          </button>
        </footer>
      </div>
    {:else if $onboardingStage === 'preferences'}
      <div class="wizard-shell">
        <div class="gentle-blue-orb" aria-hidden="true"></div>

        {#if prefStep === 'name'}
          {#key 'step-name'}
            <form
              class="wizard-card wizard-centered step-enter-slow"
              onsubmit={(e) => {
                e.preventDefault();
                advanceFromName();
              }}
            >
              <div class="wizard-mascot">
                <div class="mascot-halo" aria-hidden="true"></div>
                <MascotCanvas />
              </div>
              <label class="wizard-title" for="onboarding-display-name">Como devo te chamar?</label>
              <div class="name-input-row">
                <input
                  id="onboarding-display-name"
                  class="wizard-name-input"
                  type="text"
                  maxlength="100"
                  placeholder={$systemName || 'Seu nome'}
                  value={$prefs.name}
                  oninput={(e) => handleNameInput((e.currentTarget as HTMLInputElement).value)}
                />
                <button
                  type="submit"
                  class="arrow-next-btn"
                  aria-label="Continuar"
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            </form>
          {/key}
        {:else if prefStep === 'greeting'}
          {#key 'step-greeting'}
            <button
              type="button"
              class={['wizard-card wizard-centered greeting-stage step-enter-greeting', greetingExiting && 'is-fading-out']}
              onclick={advanceFromGreeting}
            >
              <div class="janus-speech-pill">{oiSpeech}</div>
              <div class="wizard-mascot wizard-mascot-large greeting-mascot-slow">
                <div class="mascot-halo" aria-hidden="true"></div>
                <MascotCanvas />
              </div>
              <h2 class="greeting-hero-title">{welcomeSalutation}</h2>
              <span class="greeting-skip-hint">Clique em qualquer lugar para continuar</span>
              <span class="greeting-progress-track" aria-hidden="true">
                <i class="greeting-progress-bar"></i>
              </span>
            </button>
          {/key}
        {:else if prefStep === 'visual'}
          {#key 'step-visual'}
            <div class="wizard-card wizard-panel step-enter-slow">
              <div class="wizard-head">
                <span class="wizard-dots" aria-hidden="true">
                  <i class="active"></i><i></i>
                </span>
                <h2>Como prefere seu Janus?</h2>
              </div>

              <div class="prefs-section">
                <label class="toggle">
                  <span>
                    <strong>Tema escuro</strong>
                    {#if $prefs.showHelp}
                      <small>Interface escura de alto contraste para jornadas longas.</small>
                    {/if}
                  </span>
                  <input
                    id="onboarding-dark-toggle"
                    type="checkbox"
                    checked={$prefs.theme === 'dark'}
                    onchange={(e) => setTheme((e.currentTarget as HTMLInputElement).checked ? 'dark' : 'light')}
                  />
                </label>

                <label class="toggle">
                  <span>
                    <strong>Cantos arredondados</strong>
                    {#if $prefs.showHelp}
                      <small>Desative para usar cantos retos.</small>
                    {/if}
                  </span>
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
                    {#if $prefs.showHelp}
                      <small>Mantém o Janus visível sobre outras janelas.</small>
                    {/if}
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
                  <span class="field-label" style="margin:8px 0 6px;">FONTE</span>
                  <div class="font-preset-grid" role="radiogroup" aria-label="Escolha a fonte da interface">
                    {#each FONT_PRESETS as preset (preset.id)}
                      <button
                        type="button"
                        role="radio"
                        aria-checked={$prefs.fontPreset === preset.id}
                        class={['font-preset-card', $prefs.fontPreset === preset.id && 'selected']}
                        onmouseenter={() => previewFont(preset.id as FontPreset)}
                        onmouseleave={restorePreviewFont}
                        onfocus={() => previewFont(preset.id as FontPreset)}
                        onblur={restorePreviewFont}
                        onclick={() => chooseFontPreset(preset.id as FontPreset)}
                      >
                        <strong style={`font-family:${preset.family} !important;`}>{preset.label}</strong>
                        <small>{preset.detail}</small>
                      </button>
                    {/each}
                  </div>
                </div>
              </div>

              <div class="wizard-nav-row">
                <button
                  type="button"
                  class="arrow-back-btn"
                  aria-label="Voltar"
                  onclick={() => {
                    restorePreviewFont();
                    prefStep = 'name';
                    Sound.play('softAppear');
                  }}
                >
                  ←
                </button>
                <button
                  type="button"
                  class="arrow-next-pill"
                  onclick={() => {
                    restorePreviewFont();
                    prefStep = 'extras';
                    Sound.play('softAppear');
                  }}
                >
                  <span>Avançar</span>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            </div>
          {/key}
        {:else if prefStep === 'extras'}
          {#key 'step-extras'}
            <div class="wizard-card wizard-panel step-enter-slow">
              <div class="wizard-head">
                <span class="wizard-dots" aria-hidden="true">
                  <i></i><i class="active"></i>
                </span>
                <h2>Algum outro ajuste?</h2>
              </div>

              <div class="prefs-section">
                <label class="toggle">
                  <span>
                    <strong>Mostrar ajudas</strong>
                    {#if $prefs.showHelp}
                      <small>Exibe dicas de atalhos e descrições nas opções.</small>
                    {/if}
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
                  <span>
                    <strong>Personagem animado</strong>
                    {#if $prefs.showHelp}
                      <small>Mostra o assistente Janus no cabeçalho.</small>
                    {/if}
                  </span>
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
                  <span>
                    <strong>Sons</strong>
                    {#if $prefs.showHelp}
                      <small>Reações sonoras suaves ao interagir com o Janus.</small>
                    {/if}
                  </span>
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

                <label class="toggle">
                  <span>
                    <strong>Desativar modo compacto</strong>
                    {#if $prefs.showHelp}
                      <small>Impede que o Janus fique reduzido ao modo pequeno automaticamente.</small>
                    {/if}
                  </span>
                  <input
                    id="onboarding-never-collapse-toggle"
                    type="checkbox"
                    checked={!$prefs.hover}
                    onchange={(e) =>
                      updatePrefs((p) => {
                        p.hover = !(e.currentTarget as HTMLInputElement).checked;
                      })}
                  />
                </label>
              </div>

              <div class="wizard-nav-row">
                <button
                  type="button"
                  class="arrow-back-btn"
                  aria-label="Voltar"
                  onclick={() => {
                    prefStep = 'visual';
                    Sound.play('softAppear');
                  }}
                >
                  ←
                </button>
                <button
                  id="finish-onboarding"
                  type="button"
                  class="arrow-next-pill"
                  onclick={finishPreferences}
                >
                  <span>Começar</span>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            </div>
          {/key}
        {/if}

        <footer class="onboarding-bottom-bar visible">
          <span class="footer-spacer" aria-hidden="true"></span>
          <img class="gi-logo" src="./gi-logo.png" alt="GI Geotecnologia" width="38" height="34" decoding="async" />
          <button
            type="button"
            class="release-button onboarding-version"
            aria-label={`Sobre o Janus ${APP_VERSION}`}
            onclick={openAboutInfo}
          >
            Janus {APP_VERSION}
          </button>
        </footer>

        <!-- Bottom rising notice when user switches font -->
        <div class={['font-bottom-tip', fontTipVisible && 'visible']} role="status" aria-live="polite">
          Depois você poderá adicionar seus próprios arquivos de fonte em Configurações → Aparência.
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
    overflow-x: hidden;
    display: flex;
    flex-direction: column;
    padding: 0 16px 0;
  }

  .onboarding-screen.is-splash {
    overflow: hidden;
    cursor: pointer;
  }

  /* Modern multi-layer rising blue aurora */
  .aurora-stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
  }

  .aurora-wave {
    position: absolute;
    left: 50%;
    border-radius: 50%;
    filter: blur(36px);
    opacity: 0;
    transition:
      transform 1.6s cubic-bezier(0.16, 1, 0.3, 1),
      opacity 1.35s ease;
  }

  .aurora-wave-1 {
    top: 52%;
    width: 380px;
    height: 380px;
    transform: translate(-50%, 30%) scale(0.35);
    background: radial-gradient(
      circle,
      rgba(56, 146, 224, 0.42) 0%,
      rgba(44, 110, 178, 0.24) 45%,
      rgba(44, 110, 178, 0) 75%
    );
  }

  .aurora-wave-2 {
    top: 38%;
    width: 280px;
    height: 280px;
    transform: translate(-50%, 24%) scale(0.28);
    background: radial-gradient(
      circle,
      rgba(122, 202, 255, 0.38) 0%,
      rgba(68, 152, 226, 0.16) 52%,
      rgba(68, 152, 226, 0) 76%
    );
  }

  .aurora-ring {
    position: absolute;
    left: 50%;
    top: 42%;
    width: 190px;
    height: 190px;
    border-radius: 50%;
    border: 1.5px solid rgba(94, 178, 240, 0.28);
    transform: translate(-50%, -50%) scale(0.25);
    opacity: 0;
    transition:
      transform 1.8s cubic-bezier(0.16, 1, 0.3, 1),
      opacity 1.2s ease;
  }

  .phase-aurora .aurora-wave-1 {
    opacity: 0.96;
    transform: translate(-50%, -44%) scale(1.18);
  }

  .phase-aurora .aurora-wave-2 {
    opacity: 0.9;
    transform: translate(-50%, -48%) scale(1.06);
  }

  .phase-aurora .aurora-ring {
    opacity: 0.85;
    transform: translate(-50%, -50%) scale(1.22);
  }

  .phase-wave .aurora-wave-1,
  .phase-logo .aurora-wave-1 {
    opacity: 0.72;
    transform: translate(-50%, -52%) scale(1.04);
  }

  .phase-wave .aurora-wave-2,
  .phase-logo .aurora-wave-2 {
    opacity: 0.65;
    transform: translate(-50%, -54%) scale(0.96);
  }

  .phase-wave .aurora-ring,
  .phase-logo .aurora-ring {
    opacity: 0.32;
    transform: translate(-50%, -50%) scale(1.55);
  }

  .phase-ready .aurora-wave-1 {
    opacity: 0.26;
    transform: translate(-50%, -78%) scale(0.92);
  }

  .phase-ready .aurora-wave-2 {
    opacity: 0.18;
    transform: translate(-50%, -74%) scale(0.84);
  }

  .phase-ready .aurora-ring {
    opacity: 0;
    transform: translate(-50%, -68%) scale(1.7);
  }

  /* 1-minute Easter Egg strolling Janus */
  .easter-egg-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 48px;
    height: 70px;
    overflow: hidden;
    pointer-events: none;
    z-index: 5;
  }

  .easter-egg-walker {
    position: absolute;
    bottom: 0;
    left: -80px;
    width: 66px;
    height: 66px;
    animation: janus-easter-stroll 9s linear forwards;
  }

  .easter-egg-walker canvas {
    width: 66px;
    height: 66px;
    display: block;
    animation: janus-easter-bob 0.6s ease-in-out infinite;
  }

  @keyframes janus-easter-stroll {
    0% {
      transform: translateX(0);
    }
    100% {
      transform: translateX(calc(100vw + 150px));
    }
  }

  @keyframes janus-easter-bob {
    0%, 100% {
      transform: translateY(0) rotate(-3deg);
    }
    50% {
      transform: translateY(-5px) rotate(4deg);
    }
  }

  .welcome-layout {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    transition:
      opacity 0.58s cubic-bezier(0.22, 1, 0.36, 1),
      transform 0.62s cubic-bezier(0.22, 1, 0.36, 1),
      filter 0.56s ease;
  }

  .welcome-layout.is-exiting {
    opacity: 0;
    transform: translateY(-14px) scale(0.985);
    filter: blur(4px);
    pointer-events: none;
  }

  .aurora-stage.is-exiting {
    opacity: 0;
    transition: opacity 0.6s ease;
  }

  .onboarding-card {
    width: 100%;
    max-width: 396px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin: auto;
    padding: 14px 0 16px;
  }

  .onboarding-card.is-auth-card {
    gap: 14px;
    padding: 22px 0 18px;
  }

  .onboarding-hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
    padding: 8px 0 4px;
    transition: transform 1.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.9s ease;
    will-change: transform;
  }

  .onboarding-hero.hero-splash {
    transform: translate(-18px, 64px) scale(1.06);
  }

  .onboarding-hero.hero-settled {
    transform: translate(0, 0) scale(1);
  }

  .onboarding-hero.hero-compact {
    padding: 12px 0 6px;
    gap: 10px;
  }

  .onboarding-hero.hero-compact .onboarding-mascot-wrap.emerged {
    transform: scale(0.96);
  }

  .onboarding-hero.hero-compact .onboarding-logo-wrap {
    width: 168px;
    height: 54px;
    margin-top: 2px;
  }

  .onboarding-mascot-wrap {
    position: relative;
    display: grid;
    place-items: center;
    margin-bottom: 2px;
    opacity: 0;
    transform: scale(0.42) translate(-24px, 14px);
    transition:
      transform 1.45s cubic-bezier(0.22, 1, 0.36, 1),
      opacity 1.1s ease;
  }

  .onboarding-mascot-wrap.emerged {
    opacity: 1;
    transform: scale(1.16) translate(0, 0);
  }

  .mascot-halo {
    position: absolute;
    inset: -14px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(90, 178, 242, 0.36), rgba(60, 128, 192, 0) 70%);
    pointer-events: none;
    animation: janus-halo-breathe 3.8s ease-in-out infinite;
  }

  @keyframes janus-halo-breathe {
    0%, 100% {
      transform: scale(0.94);
      opacity: 0.42;
    }
    50% {
      transform: scale(1.1);
      opacity: 0.8;
    }
  }

  .onboarding-logo-wrap {
    width: 218px;
    height: 72px;
    display: grid;
    place-items: center;
    opacity: 0;
    transform: translateX(-34px) scale(0.96);
    clip-path: inset(0 100% 0 0);
    transition:
      width 0.38s ease,
      height 0.38s ease,
      opacity 1.35s cubic-bezier(0.22, 1, 0.36, 1),
      transform 1.55s cubic-bezier(0.22, 1, 0.36, 1),
      clip-path 1.6s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .onboarding-logo-wrap.shown {
    opacity: 1;
    transform: translateX(0) scale(1);
    clip-path: inset(0 0% 0 0);
  }

  .onboarding-logo-wrap canvas {
    width: 100%;
    height: auto;
    max-height: 68px;
    object-fit: contain;
    cursor: pointer;
    transition: filter 0.28s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .onboarding-logo-wrap canvas:hover {
    transform: scale(1.03);
  }

  :global([data-theme='dark']) .onboarding-logo-wrap canvas {
    filter: invert(1) hue-rotate(180deg) brightness(1.16) contrast(1.06);
  }

  .onboarding-tagline {
    margin: 4px 0 0;
    max-width: 330px;
    line-height: 1.45;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-secondary);
    letter-spacing: 0.03em;
    opacity: 0;
    transform: translateX(-26px);
    transition:
      opacity 1.15s cubic-bezier(0.22, 1, 0.36, 1) 0.16s,
      transform 1.3s cubic-bezier(0.22, 1, 0.36, 1) 0.16s;
  }

  .onboarding-tagline.shown {
    opacity: 1;
    transform: translateX(0);
  }

  .onboarding-reveal {
    display: flex;
    flex-direction: column;
    gap: 12px;
    opacity: 0;
    transform: translateX(-24px);
    pointer-events: none;
    transition:
      opacity 1.15s cubic-bezier(0.22, 1, 0.36, 1) 0.24s,
      transform 1.35s cubic-bezier(0.22, 1, 0.36, 1) 0.22s;
  }

  .onboarding-reveal.visible {
    opacity: 1;
    transform: translateX(0);
    pointer-events: auto;
  }

  .welcome-greeting-heading {
    margin: 0 0 6px;
    text-align: center;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--ink-primary);
  }

  .onboarding-choices {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .access-hero-btn {
    position: relative;
    overflow: hidden;
    width: 100%;
    max-width: 290px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px 12px 20px;
    border-radius: var(--radius-lg);
    background: linear-gradient(135deg, #3c627c, #294a63);
    border: 1.5px solid #26455c;
    color: #ffffff;
    box-shadow: 0 6px 20px rgba(32, 66, 92, 0.24);
    transition:
      transform 0.36s cubic-bezier(0.22, 1, 0.36, 1),
      box-shadow 0.36s ease,
      border-color 0.28s ease;
  }

  .access-hero-btn:hover {
    transform: translateY(-2px);
    border-color: #62a5d6;
    box-shadow: 0 10px 26px rgba(32, 66, 92, 0.34);
  }

  .choice-sweep {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, rgba(114, 186, 235, 0.32), rgba(255, 255, 255, 0.14));
    transform: scaleX(0);
    transform-origin: left center;
    transition: transform 0.78s cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
    z-index: 0;
  }

  .access-hero-btn:hover .choice-sweep,
  .access-hero-btn:focus-visible .choice-sweep {
    transform: scaleX(1);
  }

  .access-btn-label {
    position: relative;
    z-index: 1;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .access-arrow-badge {
    position: relative;
    z-index: 1;
    width: 34px;
    height: 34px;
    border-radius: var(--radius-md);
    background: rgba(255, 255, 255, 0.18);
    display: grid;
    place-items: center;
    transition:
      transform 0.36s cubic-bezier(0.22, 1, 0.36, 1),
      background 0.24s ease,
      box-shadow 0.24s ease;
  }

  .access-hero-btn:hover .access-arrow-badge {
    transform: translateX(3px);
    background: rgba(255, 255, 255, 0.26);
  }

  .access-hero-btn.arrow-hot .access-arrow-badge {
    transform: translateX(6px) scale(1.1);
    background: #ffffff;
    color: #294a63;
    box-shadow: 0 0 14px rgba(154, 218, 255, 0.75);
  }

  /* Locked 3-column bottom bar matching main screen footer */
  .onboarding-bottom-bar {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px minmax(0, 1fr);
    align-items: center;
    min-height: 46px;
    padding: 6px 0 8px;
    border-top: 1px solid var(--border-subtle);
    flex-shrink: 0;
    margin-top: auto;
    opacity: 0;
    transform: translateY(10px);
    transition: opacity 0.85s ease 0.3s, transform 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.26s;
  }

  .onboarding-bottom-bar.visible {
    opacity: 1;
    transform: translateY(0);
  }

  .footer-spacer {
    grid-column: 1;
  }

  .onboarding-bottom-bar .gi-logo {
    grid-column: 2;
    justify-self: center;
  }

  .onboarding-version {
    grid-column: 3;
    justify-self: end;
    font-size: 10px;
    font-weight: 650;
    color: var(--accent);
    white-space: nowrap;
  }

  /* Multi-step customization wizard */
  .wizard-shell {
    position: relative;
    flex: 1;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 12px 0 0;
  }

  .gentle-blue-orb {
    position: absolute;
    left: 50%;
    top: 32%;
    width: 310px;
    height: 310px;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: radial-gradient(
      circle,
      rgba(82, 168, 236, 0.22) 0%,
      rgba(60, 128, 192, 0.08) 48%,
      rgba(60, 128, 192, 0) 74%
    );
    filter: blur(22px);
    pointer-events: none;
    animation: janus-orb-float 5.2s ease-in-out infinite;
    z-index: 0;
  }

  @keyframes janus-orb-float {
    0%, 100% {
      transform: translate(-50%, -50%) scale(0.96);
      opacity: 0.72;
    }
    50% {
      transform: translate(-50%, -54%) scale(1.08);
      opacity: 1;
    }
  }

  .wizard-card {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 444px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin: auto;
    padding-bottom: 12px;
  }

  .wizard-centered {
    align-items: center;
    text-align: center;
    max-width: 380px;
  }

  .step-enter-slow {
    animation: wizard-slide-in-smooth 1.05s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .step-enter-greeting {
    animation: wizard-slide-in-smooth 1.45s cubic-bezier(0.22, 1, 0.36, 1) both;
    transition:
      opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1),
      transform 0.68s cubic-bezier(0.22, 1, 0.36, 1),
      filter 0.65s ease;
  }

  .step-enter-greeting.is-fading-out {
    opacity: 0 !important;
    transform: translateY(-12px) scale(0.985) !important;
    filter: blur(3px) !important;
  }

  @keyframes wizard-slide-in-smooth {
    0% {
      opacity: 0;
      transform: translateY(24px) scale(0.97);
      filter: blur(3px);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  .wizard-mascot {
    position: relative;
    display: grid;
    place-items: center;
    margin-bottom: 4px;
  }

  .wizard-mascot-large {
    transform: scale(1.28);
    margin: 12px 0 16px;
  }

  .greeting-mascot-slow {
    animation: greeting-mascot-float 4.2s ease-in-out infinite;
  }

  @keyframes greeting-mascot-float {
    0%, 100% {
      transform: scale(1.28) translateY(0);
    }
    50% {
      transform: scale(1.31) translateY(-5px);
    }
  }

  .janus-speech-pill {
    position: relative;
    display: inline-block;
    padding: 9px 22px;
    border-radius: var(--radius-pill);
    background: var(--surface-card-strong);
    border: 1.5px solid var(--border-accent);
    color: var(--accent);
    font-size: 16.5px;
    font-weight: 700;
    box-shadow: 0 10px 26px rgba(40, 88, 128, 0.16);
    animation: speech-pop 1.25s cubic-bezier(0.22, 1, 0.36, 1) 0.32s both;
  }

  .janus-speech-pill::after {
    content: '';
    position: absolute;
    left: 50%;
    bottom: -6px;
    width: 10px;
    height: 10px;
    background: var(--surface-card-strong);
    border-right: 1.5px solid var(--border-accent);
    border-bottom: 1.5px solid var(--border-accent);
    transform: translateX(-50%) rotate(45deg);
  }

  @keyframes speech-pop {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.92);
      filter: blur(2px);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  .wizard-title {
    font-size: 19px;
    font-weight: 700;
    color: var(--ink-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .name-input-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }

  .wizard-name-input {
    flex: 1;
    font-size: 14px !important;
    padding: 12px 14px !important;
    border-radius: var(--radius-md) !important;
  }

  .arrow-next-btn {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: var(--radius-md);
    background: var(--accent);
    color: var(--accent-ink);
    display: grid;
    place-items: center;
    box-shadow: 0 4px 14px rgba(45, 78, 102, 0.25);
    transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease, box-shadow 0.22s ease;
  }

  .arrow-next-btn:hover {
    background: var(--accent-hover);
    transform: translateX(2px) scale(1.03);
    box-shadow: 0 6px 18px rgba(45, 78, 102, 0.32);
  }

  .greeting-stage {
    padding: 28px 18px;
    border-radius: var(--radius-lg);
    cursor: pointer;
    gap: 12px;
  }

  .greeting-hero-title {
    margin: 2px 0 0;
    font-size: 18.5px;
    font-weight: 650;
    color: var(--ink-primary);
    letter-spacing: -0.015em;
    line-height: 1.35;
    animation: speech-pop 1.35s cubic-bezier(0.22, 1, 0.36, 1) 0.78s both;
  }

  .greeting-skip-hint {
    font-size: 10.5px;
    color: var(--ink-muted);
    letter-spacing: 0.02em;
    margin-top: 6px;
    animation: speech-pop 1.2s cubic-bezier(0.22, 1, 0.36, 1) 1.45s both;
  }

  .greeting-progress-track {
    width: 112px;
    height: 3px;
    border-radius: var(--radius-pill);
    background: rgba(104, 141, 165, 0.2);
    overflow: hidden;
    margin-top: 2px;
    animation: speech-pop 1s ease 1.45s both;
  }

  .greeting-progress-bar {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--accent);
    transform-origin: left center;
    animation: greeting-bar-fill 8.1s linear forwards;
  }

  @keyframes greeting-bar-fill {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }

  .wizard-head {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
  }

  .wizard-head h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: var(--ink-primary);
    letter-spacing: -0.02em;
  }

  .wizard-dots {
    display: inline-flex;
    gap: 6px;
  }

  .wizard-dots i {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--border-control);
    transition: width 0.32s cubic-bezier(0.16, 1, 0.3, 1), background 0.24s ease;
  }

  .wizard-dots i.active {
    width: 22px;
    background: var(--accent);
  }

  .prefs-section {
    background: var(--surface-card);
    border: 1px solid var(--border-card);
    border-radius: var(--radius-lg);
    padding: 12px 14px;
    box-shadow: 0 4px 18px rgba(10, 22, 32, 0.06);
  }

  .wizard-nav-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 2px;
  }

  .arrow-back-btn {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-md);
    background: var(--surface-control);
    border: 1px solid var(--border-control);
    color: var(--ink-secondary);
    font-size: 16px;
    display: grid;
    place-items: center;
    transition: background 0.18s ease, transform 0.2s ease, color 0.18s ease;
  }

  .arrow-back-btn:hover {
    background: var(--surface-control-hover);
    color: var(--ink-primary);
    transform: translateX(-2px);
  }

  .arrow-next-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: var(--radius-md);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 12.5px;
    font-weight: 700;
    box-shadow: 0 4px 14px rgba(45, 78, 102, 0.22);
    transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease, box-shadow 0.22s ease;
  }

  .arrow-next-pill:hover {
    background: var(--accent-hover);
    transform: translateX(2px);
    box-shadow: 0 6px 18px rgba(45, 78, 102, 0.3);
  }

  /* Rising bottom notice when switching font */
  .font-bottom-tip {
    position: fixed;
    left: 50%;
    bottom: 56px;
    transform: translate(-50%, 28px);
    opacity: 0;
    pointer-events: none;
    max-width: calc(100vw - 36px);
    padding: 10px 15px;
    border-radius: var(--radius-md);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 600;
    text-align: center;
    box-shadow: 0 10px 28px rgba(10, 22, 32, 0.28);
    z-index: 30;
    transition: transform 0.45s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.35s ease;
  }

  .font-bottom-tip.visible {
    opacity: 1;
    transform: translate(-50%, 0);
  }

  /* Auth form & staggered field animations */
  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    background: var(--surface-card);
    border: 1px solid var(--border-card);
    border-radius: var(--radius-lg);
    padding: 13px;
    box-shadow: 0 6px 20px rgba(10, 22, 32, 0.08);
  }

  .auth-step-enter {
    animation: auth-card-in 0.52s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  @keyframes auth-card-in {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .auth-field {
    display: flex;
    flex-direction: column;
    animation: auth-field-rise 0.45s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .auth-stagger-1 { animation-delay: 0.04s; }
  .auth-stagger-2 { animation-delay: 0.09s; }
  .auth-stagger-3 { animation-delay: 0.14s; }
  .auth-stagger-4 { animation-delay: 0.19s; }

  @keyframes auth-field-rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .local-account-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 8px;
    width: 100%;
    padding: 9px 14px;
    margin: 2px 0 0;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface-control);
    color: var(--accent);
    font-size: 11.5px;
    font-weight: 700;
    transition: background 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
  }

  .local-account-banner:hover:not(:disabled) {
    background: var(--surface-control-hover);
    border-color: var(--border-accent);
    transform: translateY(-1px);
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
    transition: background 0.18s ease, color 0.18s ease;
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
    margin-bottom: 5px;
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
    gap: 7px;
    margin-top: 8px;
  }

  .auth-secondary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .range-group {
    padding: 9px 0 4px;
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
    gap: 8px;
    max-height: 208px;
    overflow-y: auto;
    padding: 6px 5px;
    margin: -2px -3px 0;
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
    transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }

  .font-preset-card:focus-visible {
    outline-offset: -2px;
  }

  .font-preset-card:hover {
    border-color: var(--border-accent);
    transform: translateY(-2px);
  }

  .font-preset-card strong {
    font-size: 11px;
    color: var(--ink-primary);
  }

  .font-preset-card small {
    font-size: 8.8px;
    color: var(--ink-muted);
    line-height: 1.35;
  }

  .font-preset-card.selected {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  @media (max-width: 380px) {
    .font-preset-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .aurora-wave,
    .aurora-ring,
    .gentle-blue-orb,
    .mascot-halo,
    .onboarding-hero,
    .onboarding-mascot-wrap,
    .onboarding-logo-wrap,
    .onboarding-tagline,
    .onboarding-reveal,
    .onboarding-bottom-bar,
    .step-enter-slow,
    .auth-step-enter,
    .auth-field,
    .choice-sweep,
    .font-bottom-tip {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
