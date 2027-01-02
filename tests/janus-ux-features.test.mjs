import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractVincularCadastroDifferences,
  findWhiteDialogRegion,
  isGeosystemWindowTitle
} from '../src/modules/vision/geosystem.mjs';
import {
  BUILTIN_HELP_CARDS,
  answerHelpQuestion,
  filterHelpArticles,
  prepareHelpArticles
} from '../src/modules/ajuda/ajuda.mjs';
import {
  QUICK_SHORTCUT_KEYS,
  applyQuickSlotsToBindings,
  assignQuickSlot,
  buildQuickSlotsFromBindings,
  computeDraftNumbering,
  moveCategoryInItems
} from '../src/models/divergence-order.mjs';
import {
  buildDivergencesPdf,
  buildProjectPanoramaPdf,
  encodePdfText
} from '../src/modules/oficina/pdf-generator.mjs';
import {
  COOLDOWN_BUSY_MS,
  COOLDOWN_DEFAULT_MS,
  buildCallPayload,
  computeCooldownRecord,
  filterAndGroupRecipients,
  getRecipientCooldownState,
  isEligibleCallRecipient
} from '../src/modules/calls/team-calls.mjs';

test('Vision GeoSystem: detects GeoSystem & Vincular Cadastro window titles', () => {
  assert.equal(isGeosystemWindowTitle('GeoSystem - Cadastro Técnico Municipal'), true);
  assert.equal(isGeosystemWindowTitle('Vincular Cadastro'), true);
  assert.equal(isGeosystemWindowTitle('Bloco de Notas'), false);
});

test('Vision GeoSystem: locates white dialog region inside dark parent window', () => {
  const width = 400;
  const height = 300;
  const rgba = new Uint8ClampedArray(width * height * 4);
  // Fill dark background (#1e2630)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 30;
    rgba[i + 1] = 38;
    rgba[i + 2] = 48;
    rgba[i + 3] = 255;
  }
  // Draw white dialog [80..320, 70..230]
  for (let y = 70; y < 230; y += 1) {
    for (let x = 80; x < 320; x += 1) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 250;
      rgba[idx + 1] = 250;
      rgba[idx + 2] = 250;
    }
  }
  const [rx, ry, rw, rh] = findWhiteDialogRegion(rgba, width, height);
  assert.ok(rx >= 50 && rx <= 85, `expected dialog X crop near 60..80, got ${rx}`);
  assert.ok(ry >= 10 && ry <= 70, `expected dialog Y crop padded above 70, got ${ry}`);
  assert.ok(rw >= 220 && rw < width);
  assert.ok(rh >= 160 && rh < height);
});

test('Vision GeoSystem: extracts 1st (top) Diferença as Lote and 2nd (bottom) Diferença as Construção', () => {
  // Inline / row layout
  const inlineItems = [
    { text: 'Vincular Cadastro', bbox: { x0: 120, y0: 40, x1: 310, y1: 64 }, kind: 'line' },
    { text: 'Diferença: -18,45', bbox: { x0: 130, y0: 140, x1: 320, y1: 162 }, kind: 'line' },
    { text: 'Diferença: +64,20', bbox: { x0: 130, y0: 260, x1: 320, y1: 282 }, kind: 'line' }
  ];
  const inlineRes = extractVincularCadastroDifferences(inlineItems, 800, 600);
  assert.equal(inlineRes.vincularDetected, true);
  assert.equal(inlineRes.lot?.value, '-18,45');
  assert.equal(inlineRes.built?.value, '+64,20');

  // Columnar table layout (two "Diferença" headers stacked vertically, values in cells underneath)
  const tableItems = [
    { text: 'Vincular', bbox: { x0: 100, y0: 30, x1: 175, y1: 50 }, kind: 'word' },
    { text: 'Cadastro', bbox: { x0: 182, y0: 30, x1: 265, y1: 50 }, kind: 'word' },
    { text: 'Diferença', bbox: { x0: 420, y0: 110, x1: 495, y1: 128 }, kind: 'word' },
    { text: '0,00', bbox: { x0: 432, y0: 140, x1: 480, y1: 158 }, kind: 'word' },
    { text: 'Diferença', bbox: { x0: 420, y0: 250, x1: 495, y1: 268 }, kind: 'word' },
    { text: '-32,10', bbox: { x0: 425, y0: 282, x1: 485, y1: 300 }, kind: 'word' }
  ];
  const tableRes = extractVincularCadastroDifferences(tableItems, 800, 600);
  assert.equal(tableRes.vincularDetected, true);
  assert.equal(tableRes.lot?.isZero, true);
  assert.equal(tableRes.built?.value, '-32,10');
});

test('Ajuda plugin: omits raw parameter/linkage/divergence meta-cards and hides document source/ref', () => {
  const rawCards = [
    {
      source: 'Manual Juazeiro.pdf',
      ref: 'Pág. 4',
      title: 'Parâmetros para o vínculo cadastral',
      text: 'Tabela oficial de parâmetros para o vínculo e códigos de divergências.',
      images: []
    },
    {
      source: 'Manual Juazeiro.pdf',
      ref: 'Pág. 19',
      title: '4.2 - Cobertura de posto e marquise comercial',
      text: 'Marquises estruturais cobertas com uso comercial devem ter sua projeção aferida.',
      images: []
    }
  ];

  const articles = prepareHelpArticles([...rawCards, ...BUILTIN_HELP_CARDS], {});
  assert.ok(articles.some((a) => a.title.includes('Cobertura de posto')));
  assert.equal(
    articles.some((a) => a.title.toLowerCase().includes('parâmetros para o vínculo')),
    false
  );
  // Ensure source and ref are never exposed on help articles
  for (const art of articles) {
    assert.equal('source' in art, false);
    assert.equal('ref' in art, false);
    assert.ok(art.category && art.categoryName);
  }

  const answer = answerHelpQuestion(articles, 'piscina descoberta conta como área construída?');
  assert.equal(answer.found, true);
  assert.ok(answer.answerParagraphs.length >= 1);
  assert.ok(filterHelpArticles(articles, '', 'construcoes').length >= 1);
});

test('Divergence ordering & quick shortcuts: renumbers live and keeps unassigned divergences without fallback keys', () => {
  const items = [
    { category: 'Lote', text: 'Área de lote divergente', include: true },
    { category: 'Construção', text: 'Área construída maior', include: true },
    { category: 'Construção', text: 'Área construída menor', include: true },
    { category: 'Testada', text: 'Testada divergente', include: true }
  ];

  // Move category index 1 ('Construção') to index 0
  const reordered = moveCategoryInItems(items, 1, 0, true);
  const numbering = computeDraftNumbering(reordered);
  assert.equal(reordered[0].category, 'Construção');
  assert.equal(numbering[0].code, '1.1');
  assert.equal(numbering[1].code, '1.2');
  assert.equal(numbering[2].code, '2.1');
  assert.equal(numbering[3].code, '3.1');

  // Assign only 'Testada' to shortcut 1; 'Construção' and 'Lote' remain unassigned ('')
  let slots = Object.fromEntries(QUICK_SHORTCUT_KEYS.map((k) => [k, '']));
  slots = assignQuickSlot(slots, '1', 'Testada');
  // Reassigning 'Testada' to slot '2' clears slot '1'
  slots = assignQuickSlot(slots, '2', 'Testada');
  assert.equal(slots['1'], '');
  assert.equal(slots['2'], 'Testada');

  const categories = ['Construção', 'Lote', 'Testada'];
  const bindings = applyQuickSlotsToBindings(categories, slots, 'Control+Shift');
  assert.equal(bindings['category:Testada'], 'Control+Shift+2');
  assert.equal(bindings['category:Construção'], '');
  assert.equal(bindings['category:Lote'], '');

  const roundTrip = buildQuickSlotsFromBindings(categories, bindings, 'Control+Shift');
  assert.equal(roundTrip['2'], 'Testada');
  assert.equal(roundTrip['1'], '');
});

test('PDF generator: produces valid ISO PDF 1.4 binaries for Divergences and Project Panorama', () => {
  const encoded = encodePdfText('Construção: 120,50 m² — Seção (A)');
  assert.ok(encoded.startsWith('(') && encoded.endsWith(')'));
  assert.ok(encoded.includes('\\(') && encoded.includes('\\)'));

  const sampleGroups = [
    {
      id: 'category:Construção',
      number: 1,
      name: 'Construção',
      items: [{ key: '1', category: 'Construção', text: 'Área construída divergente em m².' }]
    }
  ];

  const divPdf = buildDivergencesPdf({
    city: { id: 'juazeiro', name: 'Juazeiro do Norte', source: 'Manual.pdf', items: sampleGroups[0].items },
    groups: sampleGroups,
    shortcuts: { Construção: 'Ctrl + Shift + 1' },
    notes: { Construção: 'Verificar edículas nos fundos.' },
    userName: 'Kawan Lemes',
    sectorLabel: 'Controle de Qualidade',
    appVersion: '2.1.0'
  });

  const decoder = new TextDecoder('latin1');
  const divText = decoder.decode(divPdf);
  assert.ok(divText.startsWith('%PDF-1.4'));
  assert.ok(divText.includes('xref'));
  assert.ok(divText.trimEnd().endsWith('%%EOF'));

  const panPdf = buildProjectPanoramaPdf({
    city: { id: 'juazeiro', name: 'Juazeiro do Norte', source: 'Manual.pdf', items: sampleGroups[0].items },
    groups: sampleGroups,
    shortcuts: { Construção: 'Ctrl + Shift + 1' },
    filledParameters: [{ title: 'Critérios de área', text: 'Beiral até 80cm não conta.' }],
    rulesCount: 3,
    history: [
      {
        id: 'run-1',
        kind: 'check-cross',
        label: 'Check · Conferência cruzada',
        sourceName: 'lote_01.csv',
        timestamp: '2027-01-01T10:00:00.000Z',
        totalRecords: 500,
        affectedRecords: 14,
        totalIssues: 19,
        topIssueTypes: [{ label: 'QUANT.PISO', count: 12 }],
        sampleFindings: [{ code: 'CCI 1092', detail: 'QUANT.PISO: divergente da observação' }]
      }
    ]
  });
  const panText = decoder.decode(panPdf);
  assert.ok(panText.startsWith('%PDF-1.4'));
  assert.ok(panText.includes('/Count 1') || panText.includes('/Count 2'));
  assert.ok(panText.trimEnd().endsWith('%%EOF'));
});

test('Team calling: enforces sector/person eligibility and 1h busy vs 10min default cooldowns', () => {
  const caller = { id: 'u-prod-1', email: 'operador@gi.com.br' };
  const directory = [
    { id: 'u-ger-1', display_name: 'Ana Diretora', email: 'ana@gi.com.br', sector: 'gerencia' },
    { id: 'u-ate-1', display_name: 'Bruno Externo', email: 'bruno@gi.com.br', sector: 'atendimento-externo' },
    { id: 'u-cq-kawan', display_name: 'Kawan Lemes', email: 'kawan@gi.com.br', sector: 'controle-qualidade' },
    { id: 'u-cq-iloisa', display_name: 'Iloísa Santos', email: 'iloisa@gi.com.br', sector: 'controle-qualidade' },
    { id: 'u-cq-other', display_name: 'Carlos Revisão', email: 'carlos@gi.com.br', sector: 'controle-qualidade' },
    { id: 'u-prod-2', display_name: 'Pedro Produção', email: 'pedro@gi.com.br', sector: 'producao' },
    { id: 'u-prod-1', display_name: 'Eu Mesmo', email: 'operador@gi.com.br', sector: 'gerencia' }
  ];

  assert.equal(isEligibleCallRecipient(directory[0], caller), true); // Gerência
  assert.equal(isEligibleCallRecipient(directory[1], caller), true); // Atendimento Externo
  assert.equal(isEligibleCallRecipient(directory[2], caller), true); // Kawan Lemes (CQ)
  assert.equal(isEligibleCallRecipient(directory[3], caller), true); // Iloisa (CQ)
  assert.equal(isEligibleCallRecipient(directory[4], caller), false); // Outro do CQ -> bloqueado
  assert.equal(isEligibleCallRecipient(directory[5], caller), false); // Produção -> bloqueado
  assert.equal(isEligibleCallRecipient(directory[6], caller), false); // Próprio usuário -> bloqueado

  const grouped = filterAndGroupRecipients(directory, caller);
  assert.equal(grouped.length, 3);
  assert.deepEqual(
    grouped.find((g) => g.sector === 'controle-qualidade')?.members.map((m) => m.displayName),
    ['Iloísa Santos', 'Kawan Lemes']
  );

  // Cooldown rules: 10 minutes on pending/confirmed, 1 hour on busy
  const t0 = 1_700_000_000_000;
  const pendingCd = computeCooldownRecord('pending', t0);
  assert.equal(pendingCd.until - t0, COOLDOWN_DEFAULT_MS);
  assert.equal(COOLDOWN_DEFAULT_MS, 10 * 60 * 1000);

  const confirmedCd = computeCooldownRecord('confirmed', t0);
  assert.equal(confirmedCd.until - t0, 10 * 60 * 1000);

  const busyCd = computeCooldownRecord('busy', t0);
  assert.equal(busyCd.until - t0, COOLDOWN_BUSY_MS);
  assert.equal(COOLDOWN_BUSY_MS, 60 * 60 * 1000);

  const map = { 'kawan@gi.com.br': busyCd, 'ana@gi.com.br': confirmedCd };
  // After 15 minutes: Ana (confirmed -> 10m) is unlocked, Kawan (busy -> 60m) is still blocked for 45 min!
  const t15m = t0 + 15 * 60 * 1000;
  assert.equal(getRecipientCooldownState(map, 'ana@gi.com.br', t15m).blocked, false);
  const kawanState = getRecipientCooldownState(map, 'kawan@gi.com.br', t15m);
  assert.equal(kawanState.blocked, true);
  assert.equal(kawanState.remainingMinutes, 45);
  assert.ok(kawanState.label.includes('Ocupado'));

  // Payload includes active project automatically for 'ajuda-projeto'
  const payload = buildCallPayload({
    callerId: caller.id,
    callerName: 'Lucas',
    callerEmail: caller.email,
    callerSector: 'producao',
    recipient: grouped[0].members[0],
    categoryId: 'ajuda-projeto',
    projectName: 'Juazeiro do Norte'
  });
  assert.equal(payload.project_name, 'Juazeiro do Norte');
  assert.equal(payload.caller_sector_label, 'Produção');
});
