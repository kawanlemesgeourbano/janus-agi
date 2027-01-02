// Pure business logic for Janus cross-sector team calling ("Chamar"):
// - Recipient eligibility rules (any Gerência, any Atendimento Externo, and specifically Kawan Lemes or Iloisa from CQ)
// - Cooldown rules (1 hour when marked "busy", 10 minutes when confirmed or unanswered)
// - Call categories (including "Ajuda / Auxílio com projeto" with active project context)

export const COOLDOWN_BUSY_MS = 60 * 60 * 1000; // 1 hour
export const COOLDOWN_DEFAULT_MS = 10 * 60 * 1000; // 10 minutes

export const SECTOR_LABELS = {
  producao: 'Produção',
  'controle-qualidade': 'Controle de Qualidade',
  'atendimento-externo': 'Atendimento Externo',
  gerencia: 'Gerência'
};

export const CALL_CATEGORIES = [
  {
    id: 'ajuda-projeto',
    label: 'Ajuda / Auxílio com projeto',
    includeProject: true,
    description: 'Informa automaticamente o projeto em que você está trabalhando.'
  },
  {
    id: 'duvida-criterio',
    label: 'Dúvida de critério ou vínculo',
    includeProject: true,
    description: 'Solicita apoio rápido sobre regra técnica ou divergência do projeto.'
  },
  {
    id: 'alinhamento-geral',
    label: 'Alinhamento operacional',
    includeProject: false,
    description: 'Contato geral com Gerência, Atendimento Externo ou Controle de Qualidade.'
  }
];

export function normalizeTextKey(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@._\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSectorLabel(sectorId) {
  return SECTOR_LABELS[sectorId] || 'Produção';
}

/**
 * Checks whether a Controle de Qualidade member is specifically Kawan Lemes or Iloisa.
 */
export function isAllowedControleQualidadeMember(displayName, email = '') {
  const normName = normalizeTextKey(displayName);
  const emailLocal = normalizeTextKey(String(email || '').split('@')[0]).replace(/[._-]+/g, ' ');
  const tokensName = normName.split(' ').filter(Boolean);
  const tokensEmail = emailLocal.split(' ').filter(Boolean);

  const isKawanLemes =
    (tokensName.includes('kawan') && tokensName.includes('lemes')) ||
    (tokensEmail.includes('kawan') && tokensEmail.includes('lemes'));

  const isIloisa =
    tokensName.includes('iloisa') ||
    tokensEmail.includes('iloisa');

  return isKawanLemes || isIloisa;
}

/**
 * Determines if a user record from the database can be called:
 * - Anyone from `gerencia`
 * - Anyone from `atendimento-externo`
 * - Specifically `Kawan Lemes` or `Iloisa` from `controle-qualidade`
 * - Excludes the caller themselves.
 * @param {any} person
 * @param {any} [currentUser]
 */
export function isEligibleCallRecipient(person, currentUser = null) {
  if (!person || typeof person !== 'object') return false;

  const personId = String(person.userId || person.user_id || person.id || '').trim();
  const personEmail = normalizeTextKey(person.email || '');
  const personName = String(person.displayName || person.display_name || '').trim();
  const sector = normalizeTextKey(person.sector || '').replace(/\s+/g, '-');

  if (!personName && !personEmail) return false;

  if (currentUser && typeof currentUser === 'object') {
    const curId = String(currentUser.id || '').trim();
    const curEmail = normalizeTextKey(currentUser.email || '');
    if (curId && personId && curId === personId) return false;
    if (curEmail && personEmail && curEmail === personEmail) return false;
  } else if (typeof currentUser === 'string' && currentUser.trim()) {
    const curKey = normalizeTextKey(currentUser);
    if (personId && normalizeTextKey(personId) === curKey) return false;
    if (personEmail && personEmail === curKey) return false;
  }

  if (sector === 'gerencia') return true;
  if (sector === 'atendimento-externo') return true;
  if (sector === 'controle-qualidade') {
    return isAllowedControleQualidadeMember(personName, personEmail);
  }
  return false;
}

/**
 * Normalizes raw database rows and groups eligible recipients by sector order.
 * @param {any[]} rows
 * @param {any} [currentUser]
 * @param {string} [searchQuery]
 */
export function filterAndGroupRecipients(rows, currentUser = null, searchQuery = '') {
  const q = normalizeTextKey(searchQuery);
  const normalized = [];
  const seenKeys = new Set();

  for (const raw of Array.isArray(rows) ? rows : []) {
    if (!isEligibleCallRecipient(raw, currentUser)) continue;
    const id = String(raw.userId || raw.user_id || raw.id || raw.email || '').trim();
    const email = String(raw.email || '').trim();
    const displayName = String(raw.displayName || raw.display_name || email.split('@')[0] || 'Usuário').trim();
    const sector = normalizeTextKey(raw.sector || '').replace(/\s+/g, '-');
    const dedupeKey = (email ? email.toLowerCase() : id) || normalizeTextKey(displayName);
    if (!dedupeKey || seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const sectorLabel = getSectorLabel(sector);
    if (q) {
      const hay = normalizeTextKey(`${displayName} ${email} ${sectorLabel}`);
      if (!hay.includes(q)) continue;
    }

    normalized.push({
      key: dedupeKey,
      id: id || dedupeKey,
      email,
      displayName,
      sector,
      sectorLabel
    });
  }

  const groupsOrder = [
    { sector: 'gerencia', title: 'Gerência' },
    { sector: 'atendimento-externo', title: 'Atendimento Externo' },
    { sector: 'controle-qualidade', title: 'Controle de Qualidade' }
  ];

  return groupsOrder
    .map((g) => ({
      sector: g.sector,
      title: g.title,
      members: normalized
        .filter((m) => m.sector === g.sector)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'))
    }))
    .filter((g) => g.members.length > 0);
}

/**
 * Computes the cooldown record for a recipient based on call status:
 * - `'busy'`: 1 hour lock (`COOLDOWN_BUSY_MS`)
 * - `'confirmed'` or `'pending'` (no answer): 10 minutes lock (`COOLDOWN_DEFAULT_MS`)
 */
export function computeCooldownRecord(status = 'pending', nowMs = Date.now()) {
  const cleanStatus = status === 'busy' ? 'busy' : status === 'confirmed' ? 'confirmed' : 'pending';
  const duration = cleanStatus === 'busy' ? COOLDOWN_BUSY_MS : COOLDOWN_DEFAULT_MS;
  return {
    status: cleanStatus,
    until: nowMs + duration,
    updatedAt: nowMs
  };
}

/**
 * Evaluates whether calling a specific `recipientKey` is currently blocked by cooldown.
 */
export function getRecipientCooldownState(cooldownMap, recipientKey, nowMs = Date.now()) {
  const key = String(recipientKey || '').trim().toLowerCase();
  const entry = cooldownMap && key ? cooldownMap[key] : null;
  if (!entry || typeof entry.until !== 'number' || entry.until <= nowMs) {
    return {
      blocked: false,
      remainingMs: 0,
      remainingMinutes: 0,
      status: null,
      label: ''
    };
  }
  const remainingMs = entry.until - nowMs;
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const isBusy = entry.status === 'busy';
  const label = isBusy
    ? `Ocupado(a) · libera em ${remainingMinutes} min`
    : `Aguarde ${remainingMinutes} min`;

  return {
    blocked: true,
    remainingMs,
    remainingMinutes,
    status: entry.status || 'pending',
    label
  };
}

/**
 * Builds a structured call payload with caller identity, sector, email, category, and active project.
 */
export function buildCallPayload({
  callerName,
  callerEmail,
  callerSector,
  callerId = '',
  recipient,
  categoryId = 'ajuda-projeto',
  projectName = '',
  note = '',
  nowIso = new Date().toISOString()
}) {
  const category = CALL_CATEGORIES.find((c) => c.id === categoryId) || CALL_CATEGORIES[0];
  const cleanProject = category.includeProject ? String(projectName || '').trim() : '';
  const callerSectorLabel = getSectorLabel(callerSector);

  return {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    caller_id: String(callerId || '').trim(),
    caller_name: String(callerName || 'Usuário').trim().slice(0, 100),
    caller_email: String(callerEmail || '').trim().slice(0, 160),
    caller_sector: String(callerSector || 'producao'),
    caller_sector_label: callerSectorLabel,
    recipient_id: String(recipient?.id || '').trim(),
    recipient_key: String(recipient?.key || recipient?.email || recipient?.id || '').trim().toLowerCase(),
    recipient_name: String(recipient?.displayName || '').trim().slice(0, 100),
    recipient_email: String(recipient?.email || '').trim().slice(0, 160),
    recipient_sector: String(recipient?.sector || ''),
    category_id: category.id,
    category_label: category.label,
    project_name: cleanProject.slice(0, 120),
    note: String(note || '').trim().slice(0, 240),
    status: 'pending',
    created_at: nowIso
  };
}
