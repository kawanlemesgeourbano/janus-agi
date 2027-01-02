// Layer 3: Integrated "Ajuda" plugin — clean categorization, automatic doubt hunting, and distraction-free reader.
// Deliberately omits document origin (source/ref) and skips raw parameter/linkage/divergence catalog tables.
import { normalize } from '../oficina/check.mjs';
import { storage, validate } from '../oficina/guide.mjs';

export const HELP_CATEGORIES = [
  { id: 'all', label: 'Todos' },
  { id: 'construcoes', label: 'Construções e Coberturas' },
  { id: 'lotes', label: 'Lotes e Limites' },
  { id: 'pavimentos', label: 'Pavimentos e Pisos' },
  { id: 'demolicoes', label: 'Demolições e Obras' },
  { id: 'casos', label: 'Casos Especiais' }
];

const SYNONYMS = {
  rua: 'logradouro',
  avenida: 'logradouro',
  endereco: 'logradouro',
  construida: 'edificacao',
  construcao: 'edificacao',
  edificada: 'edificacao',
  predio: 'edificacao',
  casa: 'edificacao',
  imovel: 'edificacao',
  telhado: 'cobertura',
  telheiro: 'cobertura',
  aba: 'beiral',
  varanda: 'cobertura',
  garagem: 'anexo',
  edicula: 'anexo',
  quiosque: 'anexo',
  andar: 'pavimento',
  andares: 'pavimento',
  piso: 'pavimento',
  pisos: 'pavimento',
  sobrado: 'pavimento',
  terreno: 'lote',
  gleba: 'lote',
  desocupado: 'vago',
  derrubada: 'demolicao',
  demolido: 'demolicao',
  demolida: 'demolicao',
  ruina: 'demolicao',
  aumentou: 'ampliacao',
  aumento: 'ampliacao',
  diminuiu: 'reducao',
  reduzida: 'reducao'
};

const STOPWORDS = new Set([
  'que', 'como', 'quando', 'qual', 'quais', 'dos', 'das', 'uma', 'uns', 'umas',
  'para', 'com', 'por', 'sem', 'sob', 'sobre', 'entre', 'devo', 'fazer', 'faco',
  'caso', 'casos', 'tem', 'posso', 'pode', 'onde', 'esta', 'este', 'esse', 'essa',
  'isso', 'meu', 'minha', 'exemplo', 'exemplos', 'preciso', 'usar', 'sera', 'sao',
  'foi', 'ter', 'mais', 'menos', 'muito', 'ate', 'nos', 'nas', 'aos', 'pelo', 'pela'
]);

export const BUILTIN_HELP_CARDS = [
  {
    title: 'Coberturas leves, beirais, marquises e telheiros',
    text:
      'Beirais estreitos de proteção do telhado não devem ser somados como área edificada autônoma quando não configuram área coberta utilizável.\n\n' +
      'Já varandas cobertas, garagens cobertas apoiadas em pilares ou paredes e telheiros permanentes com uso definido entram na medição da área construída conforme o contorno da cobertura.\n\n' +
      'Toldos retráteis, lonas provisórias e sombreiros removíveis não caracterizam edificação permanente.',
    images: []
  },
  {
    title: 'Edificação avançando sobre dois ou mais lotes',
    text:
      'Quando uma mesma construção física ultrapassa a divisa cadastral e ocupa dois ou mais lotes contíguos, verifique na ortofoto se há uso único integrado.\n\n' +
      'Mantenha a coerência geométrica da edificação conforme o critério de seccionamento ou vínculo físico, evitando duplicar a mesma área construída integralmente nos dois cadastros sem indicação.',
    images: []
  },
  {
    title: 'Piscinas, quadras esportivas e áreas descobertas',
    text:
      'Piscinas descobertas, espelhos d’água, pisos externos cimentados e quadras sem cobertura não compõem a área edificada coberta principal, salvo quando possuírem cobertura estrutural permanente.\n\n' +
      'Casas de máquinas cobertas, vestiários e quiosques edificados ao lado da piscina devem ter sua projeção coberta aferida normalmente como construção.',
    images: []
  },
  {
    title: 'Identificação de demolição total, parcial ou ruína',
    text:
      'Compare a imagem aérea atual com o histórico anterior. Se a edificação cadastrada deixou de existir completamente e restam apenas vestígios de piso ou vegetação, trata-se de demolição total (passando a lote sem área edificada).\n\n' +
      'Quando apenas um anexo ou parte da cobertura foi removida, meça somente o corpo remanescente coberto. Estruturas destelhadas em estado de ruína inabitável não devem ser lançadas como área coberta ativa.',
    images: []
  },
  {
    title: 'Contagem de pavimentos, subsolo, sobreloja e mezanino',
    text:
      'Use a sombra na ortofoto, fachada frontal (visão de rua) e inclinação do terreno para confirmar a quantidade real de pisos da edificação.\n\n' +
      'Em terrenos em aclive ou declive, pavimentos inferiores com acesso e uso habitável ou comercial contam na multiplicação da área construída correspondente à sua projeção. Caixas-d’água elevadas e casas de máquinas isoladas no topo não contam como pavimento tipo.',
    images: []
  },
  {
    title: 'Lote vago, muros, alicerces e obras em andamento',
    text:
      'Terrenos cercados apenas por muros, grades, calçadas ou limpeza de solo permanecem caracterizados como lote vago (zero área construída).\n\n' +
      'Obras apenas na fase de terraplenagem ou fundação aberta sem cobertura concluída ainda não configuram área construída coberta aferível. Se a cobertura já estiver executada e fechada, meça a projeção coberta existente.',
    images: []
  },
  {
    title: 'Edículas, anexos nos fundos e garagens separadas',
    text:
      'Construções secundárias permanentes no mesmo lote — como edículas nos fundos, áreas gourmet cobertas, depósitos em alvenaria e garagens destacadas — devem ser somadas à área edificada total do imóvel.\n\n' +
      'Confira sempre sombras próximas aos muros de divisa nos fundos para não omitir pequenos anexos cobertos.',
    images: []
  },
  {
    title: 'Imóveis de esquina, testada principal e múltiplos acessos',
    text:
      'Em lotes de esquina ou com frente para mais de um logradouro, identifique o acesso principal da edificação (portão social, entrada comercial ou numeração visível em campo/fachada).\n\n' +
      'Em lotes vagos de esquina sem acesso definido, considere a testada voltada ao logradouro de referência cadastral ou conforme o alinhamento predominante da quadra.',
    images: []
  },
  {
    title: 'Condomínios horizontais, vilas e unidades autônomas no lote',
    text:
      'Quando existirem múltiplas residências ou salas independentes dentro de um mesmo lote, verifique se há individualização cadastral (unidades fracionadas) ou cadastro único.\n\n' +
      'Áreas comuns cobertas (portaria, salão de festas, guarita) devem seguir o tratamento de rateio ou unidade principal aplicável, sem deixar projeções cobertas fora da soma.',
    images: []
  }
];

/**
 * Cleans numbering, section codes, and bureaucratic prefixes from a help topic title.
 */
export function cleanHelpTitle(rawTitle) {
  let t = String(rawTitle || '').trim();
  t = t
    .replace(/^(?:se[cç][aã]o|cap[ií]tulo|item|anexo|parte|tópico|topico)\s*\d+(?:[.\-]\d+)*\s*[:·\-–—.]?\s*/i, '')
    .replace(/^\d+(?:\.\d+)*\s*[):·\-–—.]\s*/, '')
    .replace(/\s*[·\-–—]\s*(?:manual|contrato|prefeitura|munic[ií]pio).*$/i, '')
    .trim();
  if (!t) return 'Orientação prática';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Returns true when a raw `.janusbase` card is purely a bureaucratic parameter table,
 * linkage schema, or divergence catalog listing rather than a practical case/example.
 */
export function isExcludedParameterOrDivergenceMeta(card) {
  if (!card || typeof card.title !== 'string') return true;
  const titleFold = normalize(card.title);
  const bodyFold = normalize(card.text || '');

  // Explicit headings for parameters, linkages (vínculos), or divergence code tables
  const metaTitlePattern =
    /^(?:descricao\s+d[eo]s?\s+parametros?|parametros?\s+(?:gerais|do\s+projeto|contratuais|municipais)|tabela\s+de\s+(?:parametros|vinculos|divergencias)|vinculos?\s+(?:cadastrais|do\s+projeto|de\s+cadastro)|descricao\s+de\s+vinculos?|lista\s+de\s+divergencias|catalogo\s+de\s+divergencias|quadro\s+de\s+divergencias|codigos?\s+de\s+divergencias|padrao\s+de\s+preenchimento\s+de\s+divergencias)$/;

  if (metaTitlePattern.test(titleFold)) return true;

  if (
    (/\bparametros?\b/.test(titleFold) || /\bvinculos?\b/.test(titleFold) || /\bdivergencias?\b/.test(titleFold)) &&
    !/\b(?:exemplo|caso|construc|edificac|lote|beiral|piscina|demolic|paviment|piso|condomin|esquina|anexo|telhad|garagem|obra|muro)\b/.test(
      titleFold
    ) &&
    card.images?.length === 0 &&
    bodyFold.length < 260
  ) {
    return true;
  }

  return false;
}

/**
 * Classifies a help card into one of the clean reader categories.
 */
export function classifyHelpCategory(card) {
  const titleFold = normalize(card?.title || '');
  const textFold = normalize(`${card?.title || ''} ${card?.text || ''}`);

  if (/\b(?:demolic\w*|ruina\w*|obra\w*|andamento|reforma\w*|alicerce\w*)\b/.test(titleFold)) {
    return 'demolicoes';
  }
  if (/\b(?:paviment\w*|piso\w*|andar\w*|subsolo\w*|mezanino\w*|sobrado\w*|sotao)\b/.test(titleFold)) {
    return 'pavimentos';
  }
  if (
    /\b(?:piscina\w*|quadra\s+esportiva|condomin\w*|esquina\w*|vila\w*|posto\w*|igreja\w*|public\w*|especial|especiais)\b/.test(
      titleFold
    )
  ) {
    return 'casos';
  }
  if (/\b(?:lote\w*|terreno\w*|testada\w*|divisa\w*|desmembr\w*|englob\w*|gleba\w*|vago\w*)\b/.test(titleFold)) {
    return 'lotes';
  }
  if (
    /\b(?:construc\w*|edific\w*|cobertur\w*|beiral|beirais|marquise\w*|telhad\w*|telheir\w*|anexo\w*|edicul\w*|garagem|varanda\w*|galpao)\b/.test(
      titleFold
    )
  ) {
    return 'construcoes';
  }

  // Fallback on full body text
  if (/\b(?:demolic\w*|ruina\w*)\b/.test(textFold)) return 'demolicoes';
  if (/\b(?:paviment\w*|subsolo\w*|mezanino\w*)\b/.test(textFold)) return 'pavimentos';
  if (/\b(?:piscina\w*|condomin\w*|esquina\w*)\b/.test(textFold)) return 'casos';
  if (/\b(?:testada\w*|lote\s+vago|divisa\w*)\b/.test(textFold)) return 'lotes';
  return 'construcoes';
}

export function categoryLabel(categoryId) {
  return HELP_CATEGORIES.find((c) => c.id === categoryId)?.label ?? 'Casos Especiais';
}

/**
 * Prepares sanitized, deduplicated, categorized help articles without exposing source/ref.
 */
export function prepareHelpArticles(rawCards = [], media = {}) {
  const input = Array.isArray(rawCards) && rawCards.length > 0 ? rawCards : BUILTIN_HELP_CARDS;
  let filtered = input.filter((c) => c && typeof c.text === 'string' && c.text.trim() && !isExcludedParameterOrDivergenceMeta(c));

  // Safety fallback if a custom base had non-standard headings only
  if (filtered.length === 0 && Array.isArray(rawCards) && rawCards.length > 0) {
    filtered = rawCards.filter((c) => c && typeof c.text === 'string' && c.text.trim());
  }

  const seen = new Set();
  const articles = [];

  for (let i = 0; i < filtered.length; i++) {
    const raw = filtered[i];
    const title = cleanHelpTitle(raw.title);
    const cleanText = String(raw.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const dedupeKey = `${normalize(title)}::${normalize(cleanText.slice(0, 120))}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const category = classifyHelpCategory({ title, text: cleanText });
    const images = Array.isArray(raw.images)
      ? raw.images.map((k) => media?.[k]).filter((src) => typeof src === 'string' && src.startsWith('data:image/'))
      : [];

    const paragraphs = cleanText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    articles.push({
      id: `help-${i}-${normalize(title).replace(/\s+/g, '-').slice(0, 32)}`,
      title,
      category,
      categoryName: categoryLabel(category),
      text: cleanText,
      paragraphs,
      images
    });
  }

  return articles;
}

export function extractQueryTerms(query) {
  return [
    ...new Set(
      normalize(String(query || ''))
        .split(' ')
        .filter((w) => w.length > 2 && !STOPWORDS.has(w))
        .map((w) => SYNONYMS[w] ?? w)
    )
  ].slice(0, 20);
}

/**
 * Filters and ranks help articles by category, visual filter, and search query.
 */
export function filterHelpArticles(articles, query = '', category = 'all', onlyWithImages = false) {
  const list = Array.isArray(articles) ? articles : [];
  const words = extractQueryTerms(query);
  const rawPhrase = normalize(String(query || '')).trim();

  const candidates = list.filter(
    (a) => (category === 'all' || a.category === category) && (!onlyWithImages || a.images.length > 0)
  );

  if (!rawPhrase) {
    return candidates;
  }

  return candidates
    .map((article) => {
      const titleNorm = normalize(article.title);
      const bodyNorm = normalize(article.text);
      const titleTerms = extractQueryTerms(article.title);
      const bodyTerms = extractQueryTerms(article.text);

      let score = 0;
      if (rawPhrase.length >= 4 && titleNorm.includes(rawPhrase)) score += 18;
      else if (rawPhrase.length >= 4 && bodyNorm.includes(rawPhrase)) score += 9;

      for (const w of words) {
        if (titleTerms.includes(w) || titleNorm.includes(w)) score += 6;
        else if (bodyTerms.includes(w) || bodyNorm.includes(w)) score += 2;
      }

      if (score > 0 && article.images.length > 0) score += 1;
      return { article, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.article);
}

/**
 * Automatically hunts through the Help base to answer a user's natural-language question,
 * returning the best matching explanation paragraphs and related clickable topics.
 */
export function answerHelpQuestion(articles, question) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) {
    return { found: false, answerParagraphs: [], primary: null, related: [] };
  }

  const matches = filterHelpArticles(articles, cleanQ, 'all', false);
  if (!matches.length) {
    return { found: false, answerParagraphs: [], primary: null, related: [] };
  }

  const words = extractQueryTerms(cleanQ);
  const primary = matches[0];

  // Score paragraphs inside top 2 matches to surface the most direct answer first
  const candidateParagraphs = [];
  for (const art of matches.slice(0, 2)) {
    for (const p of art.paragraphs) {
      const pNorm = normalize(p);
      let pScore = art === primary ? 2 : 0;
      for (const w of words) {
        if (pNorm.includes(w)) pScore += 3;
      }
      candidateParagraphs.push({ text: p, score: pScore });
    }
  }

  candidateParagraphs.sort((a, b) => b.score - a.score);
  const answerParagraphs = [];
  for (const item of candidateParagraphs) {
    if (!answerParagraphs.includes(item.text)) {
      answerParagraphs.push(item.text);
    }
    if (answerParagraphs.length >= 2) break;
  }

  return {
    found: true,
    answerParagraphs,
    primary,
    related: matches.slice(0, 4)
  };
}

/**
 * Loads the persisted `.janusbase` from IndexedDB (if present) merged with built-in practical cases,
 * so both Ajuda.svelte and the Chat assistant can hunt answers automatically.
 */
export async function loadActiveHelpArticles() {
  try {
    const raw = await storage('get');
    if (raw) {
      const valid = validate(raw);
      const importedArticles = prepareHelpArticles(valid.cards, valid.media);
      const builtinArticles = prepareHelpArticles(BUILTIN_HELP_CARDS, {});
      // Imported base takes priority, supplemented by built-in practical cases whose titles don't collide
      const existingTitles = new Set(importedArticles.map((a) => normalize(a.title)));
      const merged = [
        ...importedArticles,
        ...builtinArticles.filter((b) => !existingTitles.has(normalize(b.title)))
      ];
      return { articles: merged, hasCustomBase: true, customCount: importedArticles.length };
    }
  } catch {
    /* Fall back gracefully to built-in help articles */
  }
  return {
    articles: prepareHelpArticles(BUILTIN_HELP_CARDS, {}),
    hasCustomBase: false,
    customCount: 0
  };
}
