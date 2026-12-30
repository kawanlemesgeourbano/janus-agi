import {normalize} from './model.mjs';
export const parameterTitles=[
 'ELEMENTOS A SEREM CONSIDERADOS COMO ÁREA CONSTRUÍDA',
 'ELEMENTOS A NÃO SEREM CONSIDERADOS COMO ÁREA CONSTRUÍDA',
 'CRITÉRIOS PARA O VÍNCULO'
];
const clean=s=>s.trim().replace(/^[\uF0B7\uF0D8➢•●▪]\s*/,'').replace(/\s+/g,' ');
const heading=line=>{
 const match=line.match(/^\d{1,2}\s*[.)–-]\s*(.{3,100})$/);
 return match&&match[1]===match[1].toLocaleUpperCase('pt-BR')&&/[A-ZÀ-Ý]/.test(match[1])?match[1].trim():null;
};
const isPageNoise=line=>/^P[ÁA]GINA\s+\d+(?:\s+DE\s+\d+)?$/i.test(line)||/^\d+\s*\/\s*\d+$/.test(line);
function paragraphs(lines){
 const out=[];
 for(const raw of lines){
  const line=raw.trim();
  if(!line||isPageNoise(line))continue;
  if(/^[\uF0B7\uF0D8➢•●▪]|^[-–]\s|^ATENÇÃO|^OBSERVAÇÃO|^No vincular/i.test(line)||!out.length)
   out.push(line.replace(/^[\uF0B7\uF0D8➢•●▪]\s*/,'• '));
  else out[out.length-1]+=' '+line;
 }
 // The supplied PDF visually reads 10%; extraction splits the digits in this line.
 return out.join('\n').replace(/\b1\s+0%/g,'10%').replace(/\bm\s+²/gi,'m²');
}
function matchStandardSlot(normalized){
 if(/^elementos (?:a serem )?considerados como area construida$/.test(normalized))return 0;
 if(/^elementos (?:a )?nao (?:serem )?considerados como area construida$/.test(normalized))return 1;
 if(/^(?:parametros|criterios) (?:para o|de) vinculo$/.test(normalized))return 2;
 return -1;
}
function isExtraParameterHeading(line,normalized){
 if(normalized.length<8||normalized.length>80)return false;
 if(line!==line.toLocaleUpperCase('pt-BR')||!/[A-ZÀ-Ý]/.test(line))return false;
 return /^(?:parametros|criterios|regras|tolerancias|diretrizes|orientacoes|observacoes gerais)\b/.test(normalized)
  && !/^parametros para as divergencias$/.test(normalized);
}
export function parseGuidance(pages){
 const lines=pages.join('\n').split('\n').map(s=>s.trim()).filter(s=>s&&!isPageNoise(s));
 const parameters=parameterTitles.map(title=>({title,text:''}));
 /** @type {Record<string,string>} */
 const notes={};let parameter=-1,parameterLines=[],currentCategory='',block=[];
 const flushParameter=()=>{
  if(parameter>=0&&parameterLines.length){
   const text=paragraphs(parameterLines);
   parameters[parameter].text=parameters[parameter].text?`${parameters[parameter].text}\n${text}`:text;
  }
  parameterLines=[];
 };
 const flushNotes=()=>{
  if(!currentCategory)return;
  const actionIndex=block.findIndex(l=>/no vincular/i.test(l));
  const warnings=[];
  for(let i=0;i<(actionIndex<0?block.length:actionIndex);i++)if(/^ATENÇÃO|^OBSERVAÇÃO/i.test(block[i])){
   let warning=block[i];
   while(i+1<(actionIndex<0?block.length:actionIndex)&&!/^(Área|O lote|A edificação|Não |Construção|Possível|Possivelmente|Através|Na foto|Divergência|No vincular|Imóvel|Edificação|Lote |Cadastro)/.test(clean(block[i+1])))warning+=' '+block[++i];
   warnings.push(warning);
  }
  const actionLines=actionIndex<0?[]:block.slice(actionIndex);
  const text=[...warnings,paragraphs(actionLines)].filter(Boolean).join('\n\n');
  if(text)notes[normalize(currentCategory)]=text;
 };
 for(let i=0;i<lines.length;i++){
  let line=lines[i];const name=heading(line);
  if(name){flushParameter();parameter=-1;flushNotes();currentCategory=name;block=[];continue;}
  if(currentCategory){block.push(line);continue;}
  let normalized=normalize(clean(line));
  if((normalized==='elementos a nao serem considerados como area'||normalized==='elementos a serem considerados como area')&&normalize(lines[i+1]||'')==='construida'){
   line+=' '+lines[++i];normalized=normalize(clean(line));
  }
  const slot=matchStandardSlot(normalized);
  if(slot>=0){flushParameter();parameter=slot;continue;}
  if(/^parametros para as divergencias$/.test(normalized)){flushParameter();parameter=-1;continue;}
  if(isExtraParameterHeading(clean(line),normalized)){
   flushParameter();
   const existing=parameters.findIndex(p=>normalize(p.title)===normalized);
   if(existing>=0)parameter=existing;
   else{parameters.push({title:clean(line),text:''});parameter=parameters.length-1;}
   continue;
  }
  if(parameter>=0)parameterLines.push(line);
 }
 flushParameter();flushNotes();return {parameters,notes};
}
