"""python tools/gerar_acervo.py ENTRADA SAIDA. Saída privada fora do Git."""
import sys, json, io, base64, shutil, zipfile, re
from pathlib import Path
from docx import Document
from docx.oxml.ns import qn
from PIL import Image
import fitz

src,out=map(Path,sys.argv[1:])
out.mkdir(parents=True,exist_ok=False)
cards=[]; media={}
def picture(key,raw):
    im=Image.open(io.BytesIO(raw)).convert('RGB')
    im.thumbnail((1800,1800))
    buf=io.BytesIO()
    im.save(buf,'WEBP',quality=88)
    media[key]='data:image/webp;base64,'+base64.b64encode(buf.getvalue()).decode()
    return key

def add(source,ref,title,body,images):
    cards.append(dict(source=source,ref=ref,title=title,text=body,images=list(dict.fromkeys(images))))

for file in sorted(src.iterdir()):
    ext=file.suffix.lower()
    if ext not in ['.docx','.pdf','.webp','.xlsx','.csv','.gs','.shp','.shx','.dbf','.prj','.cpg']:continue
    group={'.docx':'01 Manuais','.pdf':'01 Manuais','.webp':'02 Capturas','.gs':'03 Regras','.csv':'04 Planilhas','.xlsx':'04 Planilhas'}.get(ext,'05 Cartografia')
    folder=out/group
    folder.mkdir(exist_ok=True)
    shutil.copy2(file,folder/file.name)
    if ext=='.webp':
        labels={'image(1)':('Identificação de unidade','Exemplo de impossibilidade de identificação da unidade. Confira Aferir antes de usar diferenças zeradas.'),
                'image(2)':('Redução de lote e aumento de construção','Exemplo de tela. Lote de 1.276,69 para 1.142,73 m², redução de 133,96 m². Construção de 325,00 para 346,88 m², aumento de 21,88 m².'),
                'image':('Configuração do Gemini','Exemplo de falha de conexão na configuração do provedor de IA.')}
        if file.stem in labels:add('Exemplos de tela',file.name,*labels[file.stem],[picture(file.name,file.read_bytes())])
    if ext=='.pdf':
        for page in fitz.open(file):
            body=page.get_text().strip().replace('\uf0b7','•')
            for block in re.split(r'(?m)(?=^\d+\. +[A-Z])',body):
                if block.strip():add(file.stem,f'Página {page.number+1}',block.splitlines()[0],block.strip(),[])
    if ext!='.docx':continue
    doc=Document(file)
    name='Patos de Minas · Treinamento 02' if 'Treinamento' in file.name else file.stem
    pics={}
    with zipfile.ZipFile(file) as z:
        for path in z.namelist():
            if not path.startswith('word/media/'):continue
            dest=out/'06 Imagens originais'/file.stem/Path(path).name
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(z.read(path))
            pics['/'+path]=picture(file.stem+'/'+dest.name,dest.read_bytes())
    starts=[0,2,4,12,16,28,31,35,40,43,47,53,59] if 'Apresenta' in name else [0,4,12,27,43,50,59,72,83,92,102,112,118,132,142,157,171,175,178,188,192,203]
    used=set(); parts=[]; images=[]
    def flush():
        if parts:add(name,f'§ {start+1}',re.split(r' – | - |: ',parts[0])[0][:94],'\n'.join(parts),images)
    for i,p in enumerate(doc.paragraphs):
        t=p.text.strip()
        if (i in starts if 'Parâmetros' not in name else (i in (0,3,47,53,56,60,64,67,75) or (t and len(t)>8 and not t.startswith(('-','•')) and (i<45 or ':' in t or t.isupper())))):
            flush();start=i;parts=[];images=[]
        if t:parts.append(t)
        for a in p._p.xpath('.//a:blip'):
            k=pics[str(doc.part.related_parts[a.get(qn('r:embed'))].partname)]
            images.append(k);used.add(k)
    flush()
    boxes=list(dict.fromkeys(''.join((e.text or '' for e in n.iter(qn('w:t')))).strip() for n in doc.part.element.xpath('//w:txbxContent')))
    if boxes:add(name,'Anexo','Textos dos diagramas','\n'.join(boxes),[])
    for k in set(pics.values())-used:add(name,'Anexo','Ilustração do documento',k,[k])
for name in set(c['source'] for c in cards):
    (out/'01 Manuais'/(name+'.txt')).write_text('\n\n'.join(c['ref']+'\n'+c['text']+'\n'+'\n'.join(c['images']) for c in cards if c['source']==name),encoding='utf8')
assert set(media)=={k for c in cards for k in c['images']}
(out/'Janus.janusbase').write_text(json.dumps(dict(version=1,cards=cards,media=media),ensure_ascii=False),encoding='utf8')
print(len(cards),len(media))
