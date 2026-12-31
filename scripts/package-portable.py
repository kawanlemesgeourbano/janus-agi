"""Create a portable ZIP from an explicit executable, never from a build directory."""
import argparse,hashlib,json,zipfile
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--exe',type=Path,required=True)
parser.add_argument('--output',type=Path,required=True)
args=parser.parse_args();root=Path(__file__).resolve().parents[1]
version=json.loads((root/'package.json').read_text(encoding='utf-8'))['version']
if not args.exe.read_bytes().startswith(b'MZ'):raise SystemExit('Expected Windows executable')
args.output.mkdir(parents=True,exist_ok=True)
archive=args.output/'Janus-Windows-portatil.zip'
instructions=rf'''Janus {version} • Windows x64 • versão experimental
Extraia tudo em pasta nova. Dados em %USERPROFILE%\Documents\Janus\dados. Preserve também %LOCALAPPDATA%\Janus para o ambiente Python e o backup anterior.
Abra Vision para calibrar a leitura local das áreas e revise os modelos antes de copiar.
Use Check e Guias → Atividades extras → Escolher CSV. Em Guias e exemplos importe o arquivo privado Janus.janusbase.
A consulta e o Check funcionam sem IA. O atualizador antigo está desativado.
'''
HIDDEN_FILE_ATTR = (0o644 << 16) | 0x02
HIDDEN_DIR_ATTR = (0o755 << 16) | 0x10 | 0x02
COMPANION_DIR = '.janus'

def add_hidden_dir(zf: zipfile.ZipFile, dirname: str):
 info = zipfile.ZipInfo(dirname.rstrip('/') + '/')
 info.external_attr = HIDDEN_DIR_ATTR
 zf.writestr(info, b'')

def write_hidden(zf: zipfile.ZipFile, arcname: str, data: bytes):
 info = zipfile.ZipInfo(arcname)
 info.compress_type = zipfile.ZIP_DEFLATED
 info.external_attr = HIDDEN_FILE_ATTR
 zf.writestr(info, data)

with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as zip:
 zip.write(args.exe,'Janus.exe')
 dll=args.exe.with_name('WebView2Loader.dll')
 if dll.exists():write_hidden(zip, dll.name, dll.read_bytes())
 add_hidden_dir(zip, COMPANION_DIR)
 for name in ['CREDITS.md','LICENSE-ASSETS.md','LICENSE-COUCOU','LICENSE-FONTS.txt','THIRD-PARTY-NOTICES.txt']:
  write_hidden(zip, f'{COMPANION_DIR}/{name}', (root/name).read_bytes())
 write_hidden(zip, f'{COMPANION_DIR}/LEIA-ME.txt', instructions.encode('utf-8'))
with zipfile.ZipFile(archive) as zip:
 assert zip.testzip() is None
 assert len(zip.namelist())==8+int(dll.exists())
(args.output/'Janus-SHA256.txt').write_text(f'{hashlib.sha256(archive.read_bytes()).hexdigest()}  {archive.name}\n{hashlib.sha256(args.exe.read_bytes()).hexdigest()}  Janus.exe\n',encoding='ascii')
print('Portable package:',archive.name,archive.stat().st_size,'bytes')
