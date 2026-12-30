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

export function detectCityName(pages, filename='') {
  const head=pages.slice(0,2).join('\n');
  const cityUfRe=new RegExp(`(?:^|[\\s:–—-])([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'´\`\\s]{2,55}?)\\s*[-–—/]\\s*(${BR_UFS})(?=$|[\\s.,;:)\\]])`,'gm');
  const stripPrefix=s=>s
    .replace(/^(?:prefeitura(?:\s+municipal)?|munic[ií]pio|cidade|projeto|contrato|manual|diverg[eê]ncias?|par[aâ]metros?|base|cadastro|recadastramento|ctm|bci)\s+(?:de|da|do|das|dos|em)?\s*/gi,'')
    .replace(/^(?:de|da|do|das|dos)\s+/i,'')
    .trim();

  for(const line of head.split('\n').slice(0,45)) {
    const clean=line.trim().replace(/\s+/g,' ');
    if(!clean || clean.length>120)continue;
    let m;
    cityUfRe.lastIndex=0;
    while((m=cityUfRe.exec(clean))!==null) {
      let candidate=stripPrefix(m[1]);
      candidate=stripPrefix(candidate);
      if(candidate.length>=3 && candidate.length<=50 && !/\d/.test(candidate)) {
        return `${titleCaseCity(candidate)} - ${m[2].toUpperCase()}`;
      }
    }
  }

  const fileClean=String(filename||'').replace(/\.pdf$/i,'').replace(/[_]+/g,' ').trim();
  const fileMatch=fileClean.match(new RegExp(`([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\\s]{2,50}?)\\s*[-–—/]\\s*(${BR_UFS})\\b`,'i'));
  if(fileMatch) {
    const candidate=stripPrefix(stripPrefix(fileMatch[1]));
    if(candidate.length>=3)return `${titleCaseCity(candidate)} - ${fileMatch[2].toUpperCase()}`;
  }
  return '';
}
