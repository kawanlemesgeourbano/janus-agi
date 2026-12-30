import { normalize } from './model.mjs';

export function greeting(name, hour) {
  const firstTwo=String(name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).join(' ');
  const salutation=hour>=5&&hour<12?'Bom dia':hour>=12&&hour<18?'Boa tarde':hour>=18&&hour<24?'Boa noite':'Olá';
  const pools={
    early:[
      'Começando cedo? Já deixei tudo pronto para você.',
      'Manhã cedo e tranquila para produzir com foco.',
      'Acordou cedo? Seus atalhos já estão à mão.'
    ],
    morning:[
      'Ótima manhã! O que vamos conferir hoje?',
      'Tudo organizado por aqui para agilizar seu dia.',
      'Bom ritmo! Seus projetos estão prontos para uso.'
    ],
    afternoon:[
      'Boa tarde produtiva! Conte comigo nos seus atalhos.',
      'Seguimos firmes. Tudo certo para a próxima etapa?',
      'Tarde leve: suas divergências estão a um clique.'
    ],
    evening:[
      'Boa noite! Vamos finalizar o dia com tranquilidade.',
      'Reta final por aí? Estou aqui para ajudar.',
      'Noite serena. Seus recursos seguem prontos por aqui.'
    ],
    late:[
      'Ainda na ativa? Lembre de fazer uma pausa.',
      'Turno silencioso por aqui. Faça uma pausa breve.',
      'Madrugada produtiva! Lembre da pausa e descanse bem.'
    ]
  };
  const bucket=hour>=5&&hour<9?pools.early:hour>=9&&hour<12?pools.morning:hour>=12&&hour<18?pools.afternoon:hour>=18?pools.evening:pools.late;
  const pick=bucket[Math.abs(hour+firstTwo.length)%bucket.length];
  return {title:`${salutation}${firstTwo?', '+firstTwo:''}!`,message:pick};
}
export function defaultShortcut(index,prefix='Control+Shift') {
  const extended='Control+Shift+Alt';
  if(index<9)return `${prefix}+${index+1}`;
  if(index<21)return `${prefix}+F${index-8}`;
  if(index<30)return `${extended}+${index-20}`;
  if(index<42)return `${extended}+F${index-29}`;
  if(index<68)return `${extended}+${String.fromCharCode(65+index-42)}`;
  return '';
}
export function shortcutFromEvent(e) {
  if(['Control','Alt','Shift','Meta'].includes(e.key))return null;
  if(e.metaKey||(!e.ctrlKey&&!e.altKey))throw Error('Use Ctrl ou Alt junto com a tecla.');
  const key=e.code==='Space'?'Space':/^Key[A-Z]$/.test(e.code)?e.code.slice(3):/^Digit[0-9]$/.test(e.code)?e.code.slice(5):/^F\d{1,2}$/.test(e.code)?e.code:null;
  if(!key)throw Error('Use uma letra, número, Espaço ou F1–F12.');
  const parts=[];if(e.ctrlKey)parts.push('Control');if(e.shiftKey)parts.push('Shift');if(e.altKey)parts.push('Alt');parts.push(key);
  return parts.join('+');
}
export const shortcutText = s => s ? s.replace('Control','Ctrl').replace('Space','Espaço').split('+').join(' + ') : 'Definir atalho';

// Conservative extraction for numbered contractual catalogs. Every candidate is
// reviewed before activation. Document content is data, never executable commands.
export function parseDivergencePages(pages) {
  const items=[];let category='',buffer='',bufferPage=1,notes=false;
  const cleanLine=s=>s.trim().replace(/^[\uF0B7\uF0D8•●▪]\s*/,'').replace(/\s+/g,' ').replace(/\bm\s+²/gi,'m²').replace(/\b1\s+0%/g,'10%');
  const flush=()=>{if(buffer.trim().length>=8)items.push({key:`pdf-${items.length+1}`,category:category.trim(),text:buffer.trim().replace(/00,00(?=\s*m[²2])/g,'{X}').replace(/\blotes? A e B\b/g,m=>m.replace('A e B','{A e B}')).replace(/\blote A\b/g,'lote {A}'),page:bufferPage});buffer='';};
  for(const [pageIndex,page] of pages.entries()) {
    for(const raw of page.split('\n')) {
      const line=cleanLine(raw);if(!line)continue;
      if(/^P[ÁA]GINA\s+\d+(?:\s+DE\s+\d+)?$/i.test(line)||/^\d+\s*\/\s*\d+$/.test(line))continue;
      const heading=line.match(/^\d{1,2}\s*[.)–-]\s*(.{3,100})$/);
      if(heading && heading[1]===heading[1].toLocaleUpperCase('pt-BR') && /[A-ZÀ-Ý]/.test(heading[1])) {flush();category=heading[1].trim();notes=false;continue;}
      if(!category || /^\d+$/.test(line))continue;
      if(/^(?:aten[cç][aã]o|observa[cç][aã]o)/.test(normalize(line))) {flush();notes='warning';continue;}
      if(/^(?:no vincular|par[aâ]metros|crit[eé]rios para|[➢])|^[-–]\s/.test(normalize(line))) {flush();notes='actions';continue;}
      if(notes==='actions')continue;
      if(notes==='warning') {if(/^(?:Área|O lote|A edificação|Não consta|Não foi possível|Não é possível|Construção|Possível|Possivelmente|Divergência|Verificar|Imóvel|Edificação|Lote|Cadastro)/.test(line))notes=false;else continue;}
      if(!buffer && /^[A-ZÀ-Ý0-9\s/()–-]{3,}$/.test(line) && /[A-ZÀ-Ý]/.test(line) && line.length<=70){category+=' '+line;continue;}
      const starts=/^(?:Área|O lote|A edificação|Não consta|Não foi possível|Não é possível|Construção|Possível|Possivelmente|Divergência|Verificar|Devido|Através|Trecho|Impossível|Há |De acordo|Na foto|Seguindo|Imóvel|Edificação|Lote |Cadastro)/.test(line);
      if(buffer && (/[.!?]$/.test(buffer)||starts))flush();
      if(!buffer)bufferPage=pageIndex+1;
      buffer+=(buffer?' ':'')+line;
    }
  }
  flush();return items.slice(0,500);
}

const BR_UFS='AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO';
const LOWER_WORDS=new Set(['da','das','de','do','dos','e']);

const GENERIC_NON_CITY_RE=/^(?:elementos?\b|criterios?\b|parametros?\b|divergencias?\b|manual\b|catalogo\b|guia\b|sumario\b|indice\b|pagina\b|atencao\b|observacao\b|observacoes\b|no vincular\b|area\b|lote\b|edificacao\b|construcao\b|base cartografica\b|cartografia\b|cadastral\b|cadastro\b|recadastramento\b|gi geotecnologia\b|geotecnologia\b|geourbano\b|documento\b|anexo\b|versao\b|revisao\b|introducao\b|objetivo\b)/;

function normalizeText(raw) {
  return String(raw||'')
    .normalize('NFC')
    .replace(/[\u00A0]/g,' ')
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g,'-')
    .replace(/\s+/g,' ')
    .trim();
}

function titleCaseCity(raw) {
  return raw
    .trim()
    .replace(/\s+/g,' ')
    .split(' ')
    .map((word,idx)=>{
      const lower=word.toLocaleLowerCase('pt-BR');
      if(idx>0 && LOWER_WORDS.has(lower))return lower;
      return lower.charAt(0).toLocaleUpperCase('pt-BR')+lower.slice(1);
    })
    .join(' ');
}

function cleanCityCandidate(raw) {
  let s=normalizeText(raw)
    .replace(/\(\s*\d+\s*\)$/,'')
    .replace(/\b(?:20\d{2}|v\d+(?:\.\d+)?|rev\.?\s*\d+|final|atualizado|novo|oficial|copia|cópia)\b/gi,' ')
    .replace(/\s+/g,' ')
    .trim();

  const prefixRe=/^(?:gi\s+geotecnologia|geotecnologia|geourbano|prefeitura(?:\s+municipal)?|governo\s+municipal|secretaria(?:\s+municipal)?(?:\s+de\s+[a-zà-ÿ]+)?|munic[ií]pio|cidade|projeto|contrato|manual|cat[aá]logo|guia|lista|quadro|rela[cç][aã]o|diverg[eê]ncias?|par[aâ]metros?|crit[eé]rios?|orienta[cç][oõ]es|recadastramento(?:\s+imobili[aá]rio|\s+urbano)?|atualiza[cç][aã]o\s+cadastral|cadastro(?:\s+t[eé]cnico|\s+imobili[aá]rio|\s+multifinalit[aá]rio)?|vinculo|v[ií]nculo|as\s+diverg[eê]ncias|para\s+as\s+diverg[eê]ncias|para\s+o\s+v[ií]nculo|ctm|bci)\b[\s:./|,-]*/i;
  const suffixRe=/[\s:./|,-]+\b(?:gi\s+geotecnologia|geotecnologia|diverg[eê]ncias?|par[aâ]metros?|manual|cat[aá]logo|guia|cadastro|recadastramento|ctm|bci)\b.*$/i;
  const connectorRe=/^(?:de|da|do|das|dos|em|para|as|os|o|a)\s+/i;

  for(let i=0;i<6;i++) {
    const before=s;
    s=s.replace(/^[\s:./|,•●▪()-]+|[\s:./|,•●▪()-]+$/g,'').trim();
    s=s.replace(prefixRe,'').trim();
    s=s.replace(connectorRe,'').trim();
    s=s.replace(suffixRe,'').trim();
    if(s===before)break;
  }
  s=s.replace(/^[\s:./|,•●▪()-]+|[\s:./|,•●▪()-]+$/g,'').replace(/\s+/g,' ').trim();
  return s;
}

function isValidCityCandidate(candidate) {
  if(!candidate || candidate.length<3 || candidate.length>52)return false;
  if(/\d/.test(candidate))return false;
  if(!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´`\s-]*[A-Za-zÀ-ÿ]$/.test(candidate))return false;
  const norm=normalize(candidate);
  if(norm.length<3 || GENERIC_NON_CITY_RE.test(norm))return false;
  if(candidate.split(' ').length>7)return false;
  return true;
}

function extractCityWithUf(text, allowTrailingSpaceUf=false) {
  const clean=normalizeText(text);
  if(!clean)return '';
  const patterns=[
    new RegExp(`([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´\`\\s]{1,65}?)\\s*(?:[-/,]|\\()\\s*(${BR_UFS})\\)?(?=$|[\\s.,;:)\\]|-])`,'g')
  ];
  if(allowTrailingSpaceUf) {
    patterns.push(new RegExp(`([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´\`\\s]{1,65}?)\\s+(${BR_UFS})$`,'i'));
  }

  for(const re of patterns) {
    const matches=re.global?[...clean.matchAll(re)]:[clean.match(re)].filter(Boolean);
    for(const m of matches) {
      // Take the last segment if there were earlier dashes like "DIVERGÊNCIAS - JUAZEIRO DO NORTE"
      const segments=String(m[1]).split(/\s+[-:|/]\s+/);
      for(let idx=segments.length-1;idx>=0;idx--) {
        const candidate=cleanCityCandidate(segments[idx]);
        if(isValidCityCandidate(candidate)) {
          return `${titleCaseCity(candidate)} - ${String(m[2]).toUpperCase()}`;
        }
      }
      const whole=cleanCityCandidate(m[1]);
      if(isValidCityCandidate(whole)) {
        return `${titleCaseCity(whole)} - ${String(m[2]).toUpperCase()}`;
      }
    }
  }
  return '';
}

export function detectCityName(pages, filename='', pdfTitle='') {
  const safePages=Array.isArray(pages)?pages:[];
  const allHeadLines=safePages
    .slice(0,3)
    .join('\n')
    .split('\n')
    .map(l=>normalizeText(l))
    .filter(Boolean);

  const fileBase=normalizeText(String(filename||'').replace(/\.pdf$/i,'').replace(/_/g,' '));
  const titleBase=normalizeText(pdfTitle);
  const fileWithUf=extractCityWithUf(fileBase,true) || extractCityWithUf(titleBase,false);

  const maybeEnrichUf=(cityOnly)=>{
    if(!cityOnly)return '';
    if(fileWithUf && normalize(fileWithUf).startsWith(normalize(cityOnly)+' - ')) {
      return fileWithUf;
    }
    return cityOnly;
  };

  // 1. Explicit "City - UF" / "City / UF" / "City (UF)" / "City, UF" anywhere in first 3 pages (including footers)
  for(const line of allHeadLines) {
    if(line.length>160)continue;
    if(/^\d{1,2}\s*[.)-]/.test(line))continue;
    const withUf=extractCityWithUf(line,false);
    if(withUf)return withUf;
  }

  // 2. Explicit municipal or project headers/footers across first 2 pages even without UF
  const page12Lines=safePages
    .slice(0,2)
    .join('\n')
    .split('\n')
    .map(l=>normalizeText(l))
    .filter(Boolean);

  const explicitHeaderPatterns=[
    /(?:prefeitura\s+municipal\s+de|prefeitura\s+de|munic[ií]pio\s+de|cidade\s*[:=-]|projeto\s*[:=-]|munic[ií]pio\s*[:=-])\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´`\s-]{2,52})/i,
    /^(?:par[aâ]metros(?:\s+para\s+(?:as\s+)?diverg[eê]ncias)?|manual(?:\s+de\s+diverg[eê]ncias)?|cat[aá]logo(?:\s+de\s+diverg[eê]ncias)?|diverg[eê]ncias)\s*[-:|/•]\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´`\s-]{2,52})$/i,
    /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´`\s-]{2,52})\s*[-:|/•]\s*(?:par[aâ]metros|manual|cat[aá]logo|diverg[eê]ncias)\b/i
  ];

  for(const line of page12Lines) {
    if(line.length>160 || /^\d{1,2}\s*[.)-]/.test(line))continue;
    for(const re of explicitHeaderPatterns) {
      const m=line.match(re);
      if(m && m[1]) {
        const candidate=cleanCityCandidate(m[1]);
        if(isValidCityCandidate(candidate))return maybeEnrichUf(titleCaseCity(candidate));
      }
    }
  }

  // 3. Standalone city cover/header line at the top of Page 1 before parameters/divergences start
  const page1Lines=(safePages[0]||'')
    .split('\n')
    .map(l=>normalizeText(l))
    .filter(Boolean);

  for(const line of page1Lines.slice(0,14)) {
    if(/^\d{1,2}\s*[.)-]/.test(line))break;
    const norm=normalize(line);
    if(/^elementos (?:a serem |a nao serem |nao )?considerados/.test(norm))break;
    if(/^(?:parametros|criterios) (?:para o|de) vinculo$/.test(norm))break;
    if(/[.!?;]/.test(line))continue;
    const candidate=cleanCityCandidate(line);
    if(isValidCityCandidate(candidate)) {
      return maybeEnrichUf(titleCaseCity(candidate));
    }
  }

  // 4. PDF metadata title or filename detection (with UF or clean city/project title fallback)
  if(fileWithUf)return fileWithUf;

  for(const rawSource of [titleBase, fileBase]) {
    if(!rawSource)continue;
    const candidate=cleanCityCandidate(rawSource);
    if(isValidCityCandidate(candidate)) {
      return titleCaseCity(candidate);
    }
  }

  return '';
}

