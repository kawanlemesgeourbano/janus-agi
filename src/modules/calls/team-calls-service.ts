// Layer 3 & 4 bridge: Cross-sector team calling ("Chamar") service over Supabase DB + Realtime + OS Notifications.
import { derived, get, writable } from 'svelte/store';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, supabaseService } from '../../services/supabase';
import { tauriService } from '../../services/tauri';
import { Sound } from '../avatar/sound';
import { projectLabel } from '../../models/project-ui.mjs';
import {
  activeCity,
  authUser,
  notify,
  prefs,
  reactMascot,
  systemName
} from '../../app/state';
import {
  buildCallPayload,
  computeCooldownRecord,
  filterAndGroupRecipients,
  getRecipientCooldownState
} from './team-calls.mjs';

export type TeamRecipient = {
  key: string;
  id: string;
  email: string;
  displayName: string;
  sector: string;
  sectorLabel: string;
};

export type TeamRecipientGroup = {
  sector: string;
  title: string;
  members: TeamRecipient[];
};

export type TeamCallRecord = {
  id: string;
  caller_id: string;
  caller_name: string;
  caller_email: string;
  caller_sector: string;
  caller_sector_label: string;
  recipient_id: string;
  recipient_key: string;
  recipient_name: string;
  recipient_email: string;
  recipient_sector: string;
  category_id: string;
  category_label: string;
  project_name: string;
  note: string;
  status: 'pending' | 'confirmed' | 'busy';
  created_at: string;
};

export type CooldownEntry = {
  status: 'pending' | 'confirmed' | 'busy';
  until: number;
  updatedAt: number;
};

const COOLDOWN_STORAGE_KEY = 'janus.teamcalls.cooldowns.v1';
const REALTIME_CHANNEL_NAME = 'janus-team-calls-v1';

function loadSavedCooldowns(): Record<string, CooldownEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(COOLDOWN_STORAGE_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const now = Date.now();
      return Object.fromEntries(
        Object.entries(raw).filter(
          ([, v]) => v && typeof (v as CooldownEntry).until === 'number' && (v as CooldownEntry).until > now
        )
      ) as Record<string, CooldownEntry>;
    }
  } catch {
    /* ignore */
  }
  return {};
}

function persistCooldowns(map: Record<string, CooldownEntry>) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(COOLDOWN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export const networkOnline = writable<boolean>(
  typeof navigator !== 'undefined' ? navigator.onLine !== false : true
);

export const cooldownNow = writable<number>(Date.now());
export const callCooldowns = writable<Record<string, CooldownEntry>>(loadSavedCooldowns());
export const rawDirectoryRows = writable<unknown[]>([]);
export const directoryLoading = writable<boolean>(false);
export const directoryError = writable<string>('');
export const incomingCalls = writable<TeamCallRecord[]>([]);
export const outgoingCalls = writable<TeamCallRecord[]>([]);
export const sendingRecipientKey = writable<string>('');

export const teamCallReadiness = derived([authUser, networkOnline], ([$user, $online]) => {
  const dbConfigured = supabaseService.isConfigured;
  const loggedIn = Boolean($user);
  return {
    ready: dbConfigured && loggedIn && $online,
    dbConfigured,
    loggedIn,
    online: $online
  };
});

let activeChannel: RealtimeChannel | null = null;
let lifecycleStarted = false;
let clockInterval = 0;

function setRecipientCooldown(recipientKey: string, status: 'pending' | 'confirmed' | 'busy') {
  const cleanKey = recipientKey.trim().toLowerCase();
  if (!cleanKey) return;
  const record = computeCooldownRecord(status, Date.now()) as CooldownEntry;
  callCooldowns.update((curr) => {
    const next = { ...curr, [cleanKey]: record };
    persistCooldowns(next);
    return next;
  });
  cooldownNow.set(Date.now());
}

function isCallForCurrentUser(call: Partial<TeamCallRecord>): boolean {
  const user = get(authUser);
  if (!user) return false;
  const myId = user.id.trim();
  const myEmail = user.email.trim().toLowerCase();
  if (myId && call.recipient_id && call.recipient_id.trim() === myId) return true;
  if (myEmail && call.recipient_email && call.recipient_email.trim().toLowerCase() === myEmail) return true;
  if (myEmail && call.recipient_key && call.recipient_key.trim().toLowerCase() === myEmail) return true;
  return false;
}

function isResponseForCurrentUser(call: Partial<TeamCallRecord>): boolean {
  const user = get(authUser);
  if (!user) return false;
  const myId = user.id.trim();
  const myEmail = user.email.trim().toLowerCase();
  if (myId && call.caller_id && call.caller_id.trim() === myId) return true;
  if (myEmail && call.caller_email && call.caller_email.trim().toLowerCase() === myEmail) return true;
  return false;
}

async function triggerDesktopCallNotification(call: TeamCallRecord) {
  Sound.play('callRing');
  reactMascot('wave');
  if (tauriService.isNative) {
    await tauriService.showAndFocus().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'default') {
        await Notification.requestPermission().catch(() => 'denied');
      }
      if (Notification.permission === 'granted') {
        const projPart = call.project_name ? ` · Projeto: ${call.project_name}` : '';
        new Notification(`Chamado no Janus — ${call.caller_name}`, {
          body: `${call.caller_sector_label} (${call.caller_email})\n${call.category_label}${projPart}`,
          silent: true
        });
      }
    } catch {
      /* Fallback to in-app banner */
    }
  }
}

function handleIncomingCallEvent(call: TeamCallRecord) {
  if (!call?.id || !isCallForCurrentUser(call)) return;
  let added = false;
  incomingCalls.update((list) => {
    if (list.some((c) => c.id === call.id)) return list;
    added = true;
    return [call, ...list].slice(0, 10);
  });
  if (added) {
    void triggerDesktopCallNotification(call);
  }
}

function handleCallResponseEvent(payload: {
  id: string;
  status: 'confirmed' | 'busy';
  recipient_key?: string;
  recipient_email?: string;
  recipient_name?: string;
  caller_id?: string;
  caller_email?: string;
}) {
  if (!payload?.id || !isResponseForCurrentUser(payload)) return;
  const status = payload.status === 'busy' ? 'busy' : 'confirmed';
  const rKey = (payload.recipient_key || payload.recipient_email || '').trim().toLowerCase();
  if (rKey) {
    setRecipientCooldown(rKey, status);
  }
  outgoingCalls.update((list) =>
    list.map((c) => (c.id === payload.id ? { ...c, status } : c))
  );

  const who = payload.recipient_name || 'O destinatário';
  if (status === 'busy') {
    notify(`${who} marcou que está ocupado(a). Novo chamado bloqueado por 1 hora.`, true);
    reactMascot('focused', 'toggle');
  } else {
    notify(`${who} confirmou seu chamado!`);
    reactMascot('celebrate', 'connected');
  }
}

async function syncCurrentUserProfileToDirectory() {
  const user = get(authUser);
  if (!supabase || !user) return;
  const $prefs = get(prefs);
  const displayName = ($prefs.name || user.displayName || get(systemName) || user.email.split('@')[0]).trim();
  const sector = user.adminSector || $prefs.sector || 'producao';
  try {
    await supabase.from('user_sectors').upsert(
      {
        user_id: user.id,
        email: user.email.trim().toLowerCase(),
        display_name: displayName,
        sector,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'email' }
    );
  } catch {
    /* Optional sync if user_sectors has stricter RLS */
  }
}

function teardownRealtime() {
  if (supabase && activeChannel) {
    void supabase.removeChannel(activeChannel);
    activeChannel = null;
  }
}

function connectRealtimeChannel() {
  teardownRealtime();
  const user = get(authUser);
  if (!supabase || !user) return;

  const channel = supabase.channel(REALTIME_CHANNEL_NAME, {
    config: { broadcast: { self: false } }
  });

  channel
    .on('broadcast', { event: 'call:new' }, ({ payload }) => {
      if (payload) handleIncomingCallEvent(payload as TeamCallRecord);
    })
    .on('broadcast', { event: 'call:response' }, ({ payload }) => {
      if (payload) handleCallResponseEvent(payload);
    })
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'team_calls' },
      ({ new: row }) => {
        if (row) handleIncomingCallEvent(row as TeamCallRecord);
      }
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'team_calls' },
      ({ new: row }) => {
        if (row && (row.status === 'confirmed' || row.status === 'busy')) {
          handleCallResponseEvent(row as TeamCallRecord & { status: 'confirmed' | 'busy' });
        }
      }
    )
    .subscribe();

  activeChannel = channel;
}

export function initTeamCallsLifecycle() {
  if (lifecycleStarted) return;
  lifecycleStarted = true;

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => networkOnline.set(true));
    window.addEventListener('offline', () => networkOnline.set(false));
    clockInterval = window.setInterval(() => {
      cooldownNow.set(Date.now());
    }, 15000);
  }

  authUser.subscribe(($user) => {
    if ($user && supabaseService.isConfigured) {
      void syncCurrentUserProfileToDirectory();
      connectRealtimeChannel();
      void refreshTeamDirectory();
    } else {
      teardownRealtime();
      incomingCalls.set([]);
    }
  });
}

export function stopTeamCallsLifecycle() {
  teardownRealtime();
  if (clockInterval) window.clearInterval(clockInterval);
  lifecycleStarted = false;
}

export async function refreshTeamDirectory(): Promise<void> {
  if (!supabase || !get(authUser)) {
    rawDirectoryRows.set([]);
    return;
  }
  directoryLoading.set(true);
  directoryError.set('');
  try {
    const { data, error } = await supabase
      .from('user_sectors')
      .select('id, user_id, email, display_name, sector')
      .in('sector', ['gerencia', 'atendimento-externo', 'controle-qualidade'])
      .limit(200);

    if (error) {
      throw Error(error.message);
    }
    rawDirectoryRows.set(Array.isArray(data) ? data : []);
  } catch (e) {
    directoryError.set(
      'Não foi possível consultar os usuários disponíveis no banco de dados. Verifique a tabela user_sectors.'
    );
    console.warn('[TeamCalls] directory query error:', e);
  } finally {
    directoryLoading.set(false);
  }
}

export function getGroupedEligibleDirectory(searchQuery = ''): TeamRecipientGroup[] {
  return filterAndGroupRecipients(get(rawDirectoryRows), get(authUser), searchQuery) as TeamRecipientGroup[];
}

export async function sendTeamCall({
  recipient,
  categoryId,
  note = ''
}: {
  recipient: TeamRecipient;
  categoryId: string;
  note?: string;
}): Promise<boolean> {
  const readiness = get(teamCallReadiness);
  const user = get(authUser);
  if (!readiness.ready || !supabase || !user) {
    notify('Conecte-se à rede e faça login para enviar um chamado.', true);
    return false;
  }

  const cd = getRecipientCooldownState(get(callCooldowns), recipient.key, Date.now());
  if (cd.blocked) {
    notify(`${recipient.displayName}: ${cd.label}.`, true);
    return false;
  }

  sendingRecipientKey.set(recipient.key);
  try {
    const $prefs = get(prefs);
    const $city = get(activeCity);
    const callerName = ($prefs.name || user.displayName || get(systemName) || user.email.split('@')[0]).trim();
    const callerSector = user.adminSector || $prefs.sector || 'producao';
    const projectName = $city?.name ? projectLabel($city.name) : '';

    // Re-verify recipient in DB (`user_sectors`) so we always use up-to-date user_id & email
    let targetRecipient = { ...recipient };
    try {
      const lookupQuery = recipient.email
        ? supabase.from('user_sectors').select('user_id, email, display_name, sector').ilike('email', recipient.email).limit(1).maybeSingle()
        : supabase.from('user_sectors').select('user_id, email, display_name, sector').ilike('display_name', recipient.displayName).limit(1).maybeSingle();
      const { data: verified } = await lookupQuery;
      if (verified) {
        targetRecipient = {
          ...targetRecipient,
          id: String(verified.user_id || targetRecipient.id),
          email: String(verified.email || targetRecipient.email),
          displayName: String(verified.display_name || targetRecipient.displayName)
        };
      }
    } catch {
      /* proceed with cached directory record */
    }

    const payload = buildCallPayload({
      callerId: user.id,
      callerName,
      callerEmail: user.email,
      callerSector,
      recipient: targetRecipient,
      categoryId,
      projectName,
      note
    }) as TeamCallRecord;

    // Persist in `team_calls` if table exists, and broadcast over Realtime channel immediately
    const { error: dbErr } = await supabase.from('team_calls').insert({
      id: payload.id,
      caller_id: payload.caller_id || null,
      caller_name: payload.caller_name,
      caller_email: payload.caller_email,
      caller_sector: payload.caller_sector,
      recipient_id: payload.recipient_id || null,
      recipient_email: payload.recipient_email,
      recipient_name: payload.recipient_name,
      recipient_sector: payload.recipient_sector,
      category_id: payload.category_id,
      category_label: payload.category_label,
      project_name: payload.project_name,
      note: payload.note,
      status: 'pending'
    });

    if (dbErr) {
      console.warn('[TeamCalls] team_calls insert fallback to broadcast:', dbErr.message);
    }

    if (activeChannel) {
      await activeChannel.send({
        type: 'broadcast',
        event: 'call:new',
        payload
      });
    }

    // Default 10-minute cooldown (upgrades to 1 hour if recipient responds 'busy')
    setRecipientCooldown(targetRecipient.key, 'pending');
    outgoingCalls.update((list) => [payload, ...list].slice(0, 12));
    reactMascot('proud', 'connected');
    notify(`Chamado enviado para ${targetRecipient.displayName}.`);
    return true;
  } catch (e) {
    notify(`Não foi possível enviar o chamado: ${String(e)}`, true);
    return false;
  } finally {
    sendingRecipientKey.set('');
  }
}

export async function respondToIncomingCall(
  call: TeamCallRecord,
  responseStatus: 'confirmed' | 'busy'
): Promise<void> {
  incomingCalls.update((list) => list.filter((c) => c.id !== call.id));
  Sound.play(responseStatus === 'confirmed' ? 'connected' : 'toggle');

  if (supabase) {
    await supabase
      .from('team_calls')
      .update({
        status: responseStatus,
        responded_at: new Date().toISOString()
      })
      .eq('id', call.id)
      .then(() => {}, () => {});
  }

  if (activeChannel) {
    await activeChannel
      .send({
        type: 'broadcast',
        event: 'call:response',
        payload: {
          id: call.id,
          status: responseStatus,
          recipient_key: call.recipient_key || call.recipient_email,
          recipient_email: call.recipient_email,
          recipient_name: call.recipient_name,
          caller_id: call.caller_id,
          caller_email: call.caller_email
        }
      })
      .catch(() => {});
  }

  if (responseStatus === 'busy') {
    notify(`Você respondeu "Ocupado(a)" para ${call.caller_name} (bloqueado por 1 hora).`);
  } else {
    notify(`Chamado de ${call.caller_name} confirmado!`);
  }
}

export function dismissIncomingCallLocally(callId: string) {
  incomingCalls.update((list) => list.filter((c) => c.id !== callId));
}
