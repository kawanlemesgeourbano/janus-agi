// Pure offline ISO PDF 1.4 report generator for Janus Check:
// 1. "Divergências Atuais do Janus" PDF
// 2. "Panorama Geral do Projeto" executive report model PDF (divergences, Check/QGIS audits, errors, rules, parameters)

const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN_X = 40;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_START_FIRST = PAGE_H - 122;
const TOP_START_NEXT = PAGE_H - 64;
const BOTTOM_LIMIT = 56;

// Unicode -> Windows-1252 special map for codepoints 0x80..0x9F (all 0xA0..0xFF match Latin-1 1:1)
const CP1252_EXT = new Map([
  [0x20ac, 0x80], // €
  [0x201a, 0x82], // ‚
  [0x0192, 0x83], // ƒ
  [0x201e, 0x84], // „
  [0x2026, 0x85], // …
  [0x2020, 0x86], // †
  [0x2021, 0x87], // ‡
  [0x02c6, 0x88], // ˆ
  [0x2030, 0x89], // ‰
  [0x0160, 0x8a], // Š
  [0x2039, 0x8b], // ‹
  [0x0152, 0x8c], // Œ
  [0x017d, 0x8e], // Ž
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201c, 0x93], // “
  [0x201d, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x02dc, 0x98], // ˜
  [0x2122, 0x99], // ™
  [0x0161, 0x9a], // š
  [0x203a, 0x9b], // ›
  [0x0153, 0x9c], // œ
  [0x017e, 0x9e], // ž
  [0x0178, 0x9f]  // Ÿ
]);

/**
 * Normalizes arbitrary Unicode text to CP1252-safe text and escapes it as a PDF literal string `(...)`.
 */
export function encodePdfText(input) {
  const clean = String(input ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[✓✔]/g, 'OK')
    .replace(/[⚠]/g, '!')
    .replace(/[→]/g, '->')
    .replace(/[←]/g, '<-');

  let out = '(';
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code === 0x5c) {
      out += '\\\\';
    } else if (code === 0x28) {
      out += '\\(';
    } else if (code === 0x29) {
      out += '\\)';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += clean[i];
    } else if (code >= 0xa0 && code <= 0xff) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else if (CP1252_EXT.has(code)) {
      out += '\\' + CP1252_EXT.get(code).toString(8).padStart(3, '0');
    } else if (code >= 0x20) {
      out += '?';
    }
  }
  out += ')';
  return out;
}

/**
 * Estimates string width in Helvetica points and wraps paragraphs to `maxWidthPt`.
 */
export function wrapPdfLines(text, fontSize = 9.5, maxWidthPt = CONTENT_W, bold = false) {
  const avgFactor = bold ? 0.545 : 0.505;
  const maxChars = Math.max(14, Math.floor(maxWidthPt / (fontSize * avgFactor)));
  const rawParagraphs = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let pos = 0; pos < word.length; pos += maxChars) {
            lines.push(word.slice(pos, pos + maxChars));
          }
        }
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        lines.push(current);
        if (word.length <= maxChars) {
          current = word;
        } else {
          current = '';
          for (let pos = 0; pos < word.length; pos += maxChars) {
            const slice = word.slice(pos, pos + maxChars);
            if (slice.length === maxChars) lines.push(slice);
            else current = slice;
          }
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

function fmtNum(val) {
  return Number(val || 0).toLocaleString('pt-BR');
}

function fmtDateBr(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '');
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function rgbFill(r, g, b) {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`;
}

function rgbStroke(r, g, b) {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`;
}

class PdfComposer {
  constructor(meta) {
    this.meta = meta;
    this.pages = [];
    this.currentOps = [];
    this.y = TOP_START_FIRST;
    this.startFirstPage();
  }

  push(op) {
    this.currentOps.push(op);
  }

  drawRect(x, y, w, h, fillRgb, strokeRgb = null, lineWidth = 0.6) {
    this.push('q');
    if (fillRgb) this.push(rgbFill(fillRgb[0], fillRgb[1], fillRgb[2]));
    if (strokeRgb) {
      this.push(rgbStroke(strokeRgb[0], strokeRgb[1], strokeRgb[2]));
      this.push(`${lineWidth.toFixed(2)} w`);
    }
    const mode = fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S';
    this.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${mode}`);
    this.push('Q');
  }

  drawLine(x1, y1, x2, y2, strokeRgb = [214, 224, 234], width = 0.6) {
    this.push('q');
    this.push(rgbStroke(strokeRgb[0], strokeRgb[1], strokeRgb[2]));
    this.push(`${width.toFixed(2)} w`);
    this.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    this.push('Q');
  }

  drawText(text, x, y, size = 9.5, bold = false, color = [24, 38, 52]) {
    if (!text) return;
    const font = bold ? '/F2' : '/F1';
    this.push('BT');
    this.push(`${rgbFill(color[0], color[1], color[2])}`);
    this.push(`${font} ${size.toFixed(2)} Tf`);
    this.push(`${x.toFixed(2)} ${y.toFixed(2)} Td`);
    this.push(`${encodePdfText(text)} Tj`);
    this.push('ET');
  }

  startFirstPage() {
    this.currentOps = [];
    this.pages.push(this.currentOps);
    // Corporate Navy Header Banner
    this.drawRect(0, PAGE_H - 96, PAGE_W, 96, [28, 61, 88]);
    this.drawRect(0, PAGE_H - 100, PAGE_W, 4, [66, 133, 178]);

    this.drawText(
      `GI GEOTECNOLOGIA  •  JANUS ${this.meta.appVersion || ''}`.trim(),
      MARGIN_X,
      PAGE_H - 28,
      8.5,
      true,
      [176, 214, 240]
    );
    this.drawText(this.meta.reportTitle, MARGIN_X, PAGE_H - 50, 16, true, [255, 255, 255]);
    const subtitle = `Projeto: ${this.meta.projectName}   |   Emitido em: ${this.meta.emittedAt}   |   Responsável: ${this.meta.operatorLabel}`;
    this.drawText(subtitle.slice(0, 118), MARGIN_X, PAGE_H - 72, 8.8, false, [222, 236, 247]);
    if (this.meta.sourceLabel) {
      this.drawText(`Referência: ${this.meta.sourceLabel}`.slice(0, 120), MARGIN_X, PAGE_H - 86, 8, false, [186, 211, 230]);
    }
    this.y = TOP_START_FIRST;
  }

  addPage() {
    this.currentOps = [];
    this.pages.push(this.currentOps);
    // Compact Continuation Header
    this.drawRect(0, PAGE_H - 42, PAGE_W, 42, [240, 245, 250]);
    this.drawLine(0, PAGE_H - 42, PAGE_W, PAGE_H - 42, [205, 219, 232], 0.8);
    this.drawText(
      `${this.meta.reportTitle}  —  ${this.meta.projectName}`,
      MARGIN_X,
      PAGE_H - 26,
      9,
      true,
      [34, 68, 96]
    );
    this.y = TOP_START_NEXT;
  }

  ensureSpace(heightNeeded) {
    if (this.y - heightNeeded < BOTTOM_LIMIT) {
      this.addPage();
    }
  }

  drawKpiRow(items) {
    if (!items?.length) return;
    const cardH = 48;
    this.ensureSpace(cardH + 12);
    const gap = 8;
    const count = items.length;
    const cardW = (CONTENT_W - gap * (count - 1)) / count;
    const topY = this.y;

    items.forEach((item, idx) => {
      const x = MARGIN_X + idx * (cardW + gap);
      this.drawRect(x, topY - cardH, cardW, cardH, [246, 249, 252], [214, 226, 237], 0.7);
      this.drawRect(x, topY - 3, cardW, 3, item.accent || [45, 98, 136]);
      this.drawText(String(item.label || '').toUpperCase(), x + 9, topY - 16, 7.3, true, [98, 116, 134]);
      this.drawText(String(item.value ?? '0'), x + 9, topY - 34, 14, true, [22, 42, 60]);
      if (item.sub) {
        this.drawText(String(item.sub).slice(0, 28), x + 9, topY - 43, 7, false, [112, 128, 144]);
      }
    });

    this.y -= cardH + 14;
  }

  drawSectionHeader(title, rightBadge = '') {
    this.ensureSpace(34);
    this.y -= 4;
    const barH = 21;
    this.drawRect(MARGIN_X, this.y - barH, CONTENT_W, barH, [232, 241, 248], [198, 216, 232], 0.6);
    this.drawRect(MARGIN_X, this.y - barH, 3.5, barH, [45, 98, 136]);
    this.drawText(title, MARGIN_X + 10, this.y - 14.5, 10.2, true, [26, 58, 84]);
    if (rightBadge) {
      const badgeW = rightBadge.length * 4.5 + 14;
      this.drawText(rightBadge, MARGIN_X + CONTENT_W - badgeW, this.y - 14, 8.2, true, [66, 104, 135]);
    }
    this.y -= barH + 8;
  }

  drawParagraph(text, { size = 9, bold = false, color = [42, 56, 70], indent = 0, spacingAfter = 5 } = {}) {
    const lines = wrapPdfLines(text, size, CONTENT_W - indent, bold);
    const lineH = size * 1.38;
    for (const line of lines) {
      this.ensureSpace(lineH + 2);
      if (line) {
        this.drawText(line, MARGIN_X + indent, this.y - size, size, bold, color);
      }
      this.y -= lineH;
    }
    this.y -= spacingAfter;
  }

  drawCalloutBox(title, bodyLines, bg = [248, 250, 252], border = [212, 224, 235]) {
    const wrapped = [];
    for (const l of bodyLines) {
      wrapped.push(...wrapPdfLines(l, 8.6, CONTENT_W - 22, false));
    }
    const lineH = 12;
    const boxH = 22 + wrapped.length * lineH + 8;
    this.ensureSpace(boxH + 6);
    this.drawRect(MARGIN_X, this.y - boxH, CONTENT_W, boxH, bg, border, 0.7);
    this.drawText(title, MARGIN_X + 10, this.y - 14, 9.2, true, [30, 62, 90]);
    let curY = this.y - 27;
    for (const wl of wrapped) {
      this.drawText(wl, MARGIN_X + 10, curY, 8.6, false, [56, 72, 88]);
      curY -= lineH;
    }
    this.y -= boxH + 8;
  }

  finalizeFooters() {
    const total = this.pages.length;
    this.pages.forEach((ops, idx) => {
      this.currentOps = ops;
      this.drawLine(MARGIN_X, 38, PAGE_W - MARGIN_X, 38, [215, 225, 235], 0.6);
      this.drawText(
        `Janus ${this.meta.appVersion || ''} • GI Geotecnologia — ${this.meta.projectName}`,
        MARGIN_X,
        25,
        7.8,
        false,
        [115, 130, 145]
      );
      const pageLabel = `Página ${idx + 1} de ${total}`;
      this.drawText(pageLabel, PAGE_W - MARGIN_X - pageLabel.length * 4.2, 25, 7.8, true, [95, 112, 128]);
    });
  }

  toUint8Array() {
    this.finalizeFooters();

    // Object layout:
    // 1: Catalog
    // 2: Pages
    // 3: Font Helvetica (/F1)
    // 4: Font Helvetica-Bold (/F2)
    // For each page i (0..N-1):
    //   5 + i*2     : Page object
    //   5 + i*2 + 1 : Content stream object
    const pageCount = this.pages.length;
    const totalObjects = 4 + pageCount * 2;
    const objects = new Array(totalObjects + 1);

    const kidsRefs = [];
    for (let i = 0; i < pageCount; i += 1) {
      kidsRefs.push(`${5 + i * 2} 0 R`);
    }

    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = `<< /Type /Pages /Kids [ ${kidsRefs.join(' ')} ] /Count ${pageCount} >>`;
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

    const encoder = new TextEncoder();

    for (let i = 0; i < pageCount; i += 1) {
      const pageObjId = 5 + i * 2;
      const streamObjId = pageObjId + 1;
      const streamContent = this.pages[i].join('\n');
      const streamBytesLen = encoder.encode(streamContent).byteLength;

      objects[pageObjId] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>`;
      objects[streamObjId] = `<< /Length ${streamBytesLen} >>\nstream\n${streamContent}\nendstream`;
    }

    const chunks = [];
    let byteOffset = 0;
    const pushStr = (str) => {
      const bytes = encoder.encode(str);
      chunks.push(bytes);
      byteOffset += bytes.byteLength;
    };

    // Header with binary marker comment per PDF 1.4 spec
    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    const offsets = new Array(totalObjects + 1).fill(0);
    for (let id = 1; id <= totalObjects; id += 1) {
      offsets[id] = byteOffset;
      pushStr(`${id} 0 obj\n${objects[id]}\nendobj\n`);
    }

    const xrefOffset = byteOffset;
    pushStr(`xref\n0 ${totalObjects + 1}\n`);
    pushStr('0000000000 65535 f \n');
    for (let id = 1; id <= totalObjects; id += 1) {
      pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }

    pushStr(
      `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    const output = new Uint8Array(byteOffset);
    let cursor = 0;
    for (const chunk of chunks) {
      output.set(chunk, cursor);
      cursor += chunk.byteLength;
    }
    return output;
  }
}

/**
 * Generates a PDF containing all current divergences, numbers, shortcuts, and category notes of Janus.
 * @param {any} [options]
 */
export function buildDivergencesPdf(options = {}) {
  const {
    city,
    groups = [],
    shortcuts = {},
    notes = {},
    userName = 'Operador Local',
    sectorLabel = 'Produção',
    appVersion = '',
    generatedAt = new Date()
  } = options || {};
  const projectName = String(city?.name || 'Projeto Local').trim();
  const totalItems = groups.reduce((acc, g) => acc + (g.items?.length || 0), 0);
  const activeShortcutCount = groups.filter((g) => Boolean(shortcuts[g.name])).length;

  const pdf = new PdfComposer({
    reportTitle: 'Catálogo de Divergências Atuais',
    projectName,
    sourceLabel: city?.source || 'Cadastro manual',
    emittedAt: fmtDateBr(generatedAt),
    operatorLabel: `${userName} (${sectorLabel})`,
    appVersion
  });

  pdf.drawKpiRow([
    { label: 'Categorias', value: fmtNum(groups.length), sub: 'grupos ordenados', accent: [45, 98, 136] },
    { label: 'Textos oficiais', value: fmtNum(totalItems), sub: 'divergências ativas', accent: [34, 139, 94] },
    { label: 'Atalhos ativos', value: `${activeShortcutCount}/10`, sub: 'mapeamento rápido', accent: [88, 118, 178] }
  ]);

  pdf.drawSectionHeader('Divergências Configuradas no Janus', `${groups.length} categoria(s)`);

  if (!groups.length) {
    pdf.drawCalloutBox('Nenhuma divergência cadastrada', [
      'Este projeto ainda não possui divergências registradas no momento da emissão deste PDF.',
      'Adicione divergências na tela inicial ou importe o PDF de critérios do município.'
    ]);
    return pdf.toUint8Array();
  }

  for (const g of groups) {
    const sc = shortcuts[g.name] || 'Sem atalho';
    pdf.ensureSpace(40);
    // Category Title Strip
    pdf.drawRect(MARGIN_X, pdf.y - 19, CONTENT_W, 19, [241, 246, 251], [210, 224, 236], 0.5);
    pdf.drawText(`${g.number}. ${g.name}`, MARGIN_X + 8, pdf.y - 13, 9.5, true, [24, 52, 78]);
    const scLabel = `Atalho: ${sc}`;
    pdf.drawText(
      scLabel,
      MARGIN_X + CONTENT_W - Math.min(180, scLabel.length * 4.4 + 10),
      pdf.y - 13,
      8,
      false,
      [84, 108, 130]
    );
    pdf.y -= 24;

    (g.items || []).forEach((item, idx) => {
      const prefix = `${g.number}.${idx + 1}  `;
      pdf.drawParagraph(`${prefix}${item.text}`, {
        size: 8.8,
        indent: 8,
        color: [35, 48, 62],
        spacingAfter: 4
      });
    });

    const note = String(notes?.[g.name] || '').trim();
    if (note && !note.startsWith('Este projeto ainda não tem orientações')) {
      pdf.drawParagraph(`Orientação: ${note}`, {
        size: 8.1,
        indent: 12,
        color: [92, 110, 128],
        spacingAfter: 6
      });
    }
    pdf.y -= 4;
  }

  return pdf.toUint8Array();
}

/**
 * Generates the comprehensive "Panorama do Projeto" PDF report model consolidating everything done
 * on the project so far: KPIs, Check & QGIS audit reports, error breakdowns, rules, parameters, and divergences.
 * @param {any} [options]
 */
export function buildProjectPanoramaPdf(options = {}) {
  const {
    city,
    groups = [],
    shortcuts = {},
    filledParameters = [],
    rulesCount = 0,
    history = [],
    userName = 'Operador Local',
    sectorLabel = 'Produção',
    appVersion = '',
    generatedAt = new Date()
  } = options || {};
  const projectName = String(city?.name || 'Projeto Local').trim();
  const totalDivergenceTexts = groups.reduce((acc, g) => acc + (g.items?.length || 0), 0);
  const totalRuns = history.length;
  const totalRecordsAudited = history.reduce((acc, r) => acc + (Number(r.totalRecords) || 0), 0);
  const totalAffected = history.reduce((acc, r) => acc + (Number(r.affectedRecords) || 0), 0);
  const totalIssues = history.reduce((acc, r) => acc + (Number(r.totalIssues) || 0), 0);

  const pdf = new PdfComposer({
    reportTitle: 'Panorama Geral do Projeto — Relatório Técnico',
    projectName,
    sourceLabel: city?.source || 'Cadastro manual',
    emittedAt: fmtDateBr(generatedAt),
    operatorLabel: `${userName} (${sectorLabel})`,
    appVersion
  });

  // Executive KPIs
  pdf.drawKpiRow([
    {
      label: 'Auditorias / Check',
      value: fmtNum(totalRuns),
      sub: 'execuções registradas',
      accent: [45, 98, 136]
    },
    {
      label: 'Registros avaliados',
      value: fmtNum(totalRecordsAudited),
      sub: `${fmtNum(totalAffected)} com revisão`,
      accent: [56, 128, 168]
    },
    {
      label: 'Erros / Apontamentos',
      value: fmtNum(totalIssues),
      sub: 'acumulados no projeto',
      accent: totalIssues > 0 ? [196, 82, 54] : [34, 139, 94]
    },
    {
      label: 'Divergências ativas',
      value: `${groups.length} / ${totalDivergenceTexts}`,
      sub: `${rulesCount} regras no Check`,
      accent: [34, 139, 94]
    }
  ]);

  // 1. Chronological Audit & Check History
  pdf.drawSectionHeader(
    '1. Histórico de Conferências e Auditorias Executadas',
    `${totalRuns} relatório(s)`
  );

  if (!history.length) {
    pdf.drawCalloutBox(
      'Modelo de Panorama pronto — aguardando conferências de CSV ou QGIS',
      [
        'Nenhuma conferência de planilha (Janus Check) ou rotina espacial (JanusAI / QGIS) foi registrada ainda neste projeto.',
        'Assim que você executar auditorias em Atividades Extras, Conferência Cruzada, Descrições, Áreas/Pisos ou Cadastro QGIS, os relatórios de erros e CCIs aparecerão consolidados automaticamente nesta seção.'
      ]
    );
  } else {
    history.slice(0, 20).forEach((run, idx) => {
      const rate =
        run.totalRecords > 0
          ? `${((run.affectedRecords / run.totalRecords) * 100).toFixed(1)}% com apontamento`
          : '0%';
      pdf.ensureSpace(44);
      pdf.drawRect(MARGIN_X, pdf.y - 34, CONTENT_W, 34, [247, 250, 253], [216, 226, 236], 0.6);
      pdf.drawText(
        `${idx + 1}. ${run.label}  —  ${run.sourceName || 'Arquivo local'}`,
        MARGIN_X + 8,
        pdf.y - 13,
        9,
        true,
        [24, 52, 78]
      );
      const statsLine =
        `Data: ${fmtDateBr(run.timestamp)}   |   Avaliados: ${fmtNum(run.totalRecords)}   |   ` +
        `Para revisar: ${fmtNum(run.affectedRecords)} (${rate})   |   Inconsistências: ${fmtNum(run.totalIssues)}` +
        (run.unmatchedCount ? `   |   Sem vínculo: ${fmtNum(run.unmatchedCount)}` : '');
      pdf.drawText(statsLine.slice(0, 122), MARGIN_X + 8, pdf.y - 26, 8, false, [76, 94, 112]);
      pdf.y -= 39;
    });
  }

  // 2. Consolidated Error Breakdown & Critical Samples
  pdf.drawSectionHeader('2. Diagnóstico Consolidado de Erros e Inconsistências');

  const aggregatedTypes = new Map();
  const sampleList = [];
  for (const run of history) {
    for (const t of run.topIssueTypes || []) {
      if (!t?.label) continue;
      aggregatedTypes.set(t.label, (aggregatedTypes.get(t.label) || 0) + (Number(t.count) || 0));
    }
    for (const s of run.sampleFindings || []) {
      if (sampleList.length < 18 && s?.detail) {
        sampleList.push({
          runLabel: run.label,
          code: s.code || 'Sem código',
          detail: s.detail
        });
      }
    }
  }

  const sortedTypes = [...aggregatedTypes.entries()].sort((a, b) => b[1] - a[1]);

  if (!sortedTypes.length && !sampleList.length) {
    pdf.drawParagraph(
      'Sem inconsistências acumuladas até o momento. Execute uma conferência no Janus Check para mapear os campos críticos e amostras de CCI.',
      { size: 8.8, color: [92, 108, 124], spacingAfter: 8 }
    );
  } else {
    if (sortedTypes.length) {
      pdf.drawParagraph('Principais tipos/campos de inconsistência identificados:', {
        size: 9,
        bold: true,
        color: [28, 56, 82],
        spacingAfter: 3
      });
      sortedTypes.slice(0, 10).forEach(([label, count], idx) => {
        pdf.drawParagraph(`${idx + 1}. ${label}: ${fmtNum(count)} ocorrência(s)`, {
          size: 8.6,
          indent: 10,
          color: [44, 58, 72],
          spacingAfter: 2
        });
      });
      pdf.y -= 4;
    }

    if (sampleList.length) {
      pdf.drawParagraph('Amostra de registros / CCIs com apontamentos para controle de qualidade:', {
        size: 9,
        bold: true,
        color: [28, 56, 82],
        spacingAfter: 4
      });
      sampleList.forEach((sample) => {
        pdf.drawParagraph(`• [${sample.code}] (${sample.runLabel}) — ${sample.detail}`, {
          size: 8.4,
          indent: 8,
          color: [48, 62, 76],
          spacingAfter: 3
        });
      });
    }
  }

  // 3. Project Rules & Technical Parameters
  pdf.drawSectionHeader(
    '3. Parâmetros Técnicos e Regras Operacionais Configuradas',
    `${filledParameters.length} parâmetro(s)`
  );

  pdf.drawParagraph(
    `Regras de cruzamento configuradas no Janus Check: ${rulesCount} categoria(s) com critérios preenchidos.`,
    { size: 8.8, bold: true, color: [34, 62, 88], spacingAfter: 5 }
  );

  if (!filledParameters.length) {
    pdf.drawParagraph('Nenhum parâmetro textual adicional cadastrado neste projeto.', {
      size: 8.6,
      color: [98, 114, 130],
      spacingAfter: 6
    });
  } else {
    filledParameters.forEach((param, idx) => {
      pdf.drawParagraph(`${idx + 1}. ${param.title}`, {
        size: 8.9,
        bold: true,
        color: [26, 54, 80],
        spacingAfter: 2
      });
      const preview = String(param.text || '').trim().slice(0, 420);
      pdf.drawParagraph(preview + (String(param.text || '').length > 420 ? '…' : ''), {
        size: 8.3,
        indent: 10,
        color: [56, 70, 86],
        spacingAfter: 5
      });
    });
  }

  // 4. Current Divergence Matrix Summary
  pdf.drawSectionHeader(
    '4. Matriz Atual de Divergências do Projeto',
    `${groups.length} categorias · ${totalDivergenceTexts} textos`
  );

  if (!groups.length) {
    pdf.drawParagraph('Nenhuma divergência cadastrada no projeto ativo.', {
      size: 8.6,
      color: [98, 114, 130]
    });
  } else {
    groups.forEach((g) => {
      const sc = shortcuts[g.name] || 'Sem atalho';
      const count = g.items?.length || 0;
      pdf.drawParagraph(
        `${g.number}. ${g.name}  —  ${count} texto(s)  |  Atalho: ${sc}`,
        { size: 8.8, bold: true, color: [28, 54, 78], spacingAfter: 2 }
      );
      (g.items || []).forEach((it, idx) => {
        pdf.drawParagraph(`${g.number}.${idx + 1} ${it.text}`, {
          size: 8.3,
          indent: 10,
          color: [54, 68, 84],
          spacingAfter: 2.5
        });
      });
      pdf.y -= 3;
    });
  }

  return pdf.toUint8Array();
}

/**
 * Triggers a local file download for a generated PDF `Uint8Array`.
 */
export function downloadPdfBytes(bytes, filename) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
