import { FONT_ROLES, validateFontFile, encodeFont, decodeFont } from '../../models/font-model.mjs';
import { tauriService, type FontRecord } from '../../services/tauri';

export type FontRole = 'title' | 'subtitle' | 'body';

export const FONT_ROLE_LABELS: Record<FontRole, string> = {
  title: 'Fonte título',
  subtitle: 'Fonte subtítulo',
  body: 'Fonte para texto corrido'
};

export const FONT_ROLE_SAMPLES: Record<FontRole, string> = {
  title: 'Um novo olhar com Janus',
  subtitle: 'Seu trabalho, do seu jeito',
  body: 'A informação certa para cada etapa do seu dia. 0123456789'
};

export type FontState = {
  installed: boolean;
  enabled: boolean;
  busy: boolean;
  message: string;
  selectedNames: Partial<Record<FontRole, string>>;
};

const defaultFamily = "'Segoe UI',system-ui,sans-serif";
let dbPromise: Promise<IDBDatabase> | undefined;

function database() {
  return (dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('janus-fontes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('fonts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('Não foi possível abrir o armazenamento de fontes.'));
  }));
}

async function browserFile(role: FontRole, action: string, font?: FontRecord): Promise<FontRecord | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('fonts', action === 'load' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('fonts');
    let result: FontRecord | null = null;
    const request = action === 'load' ? store.get(role) : action === 'reset' ? store.delete(role) : store.put(font, role);
    request.onsuccess = () => {
      result = action === 'load' ? (request.result ?? null) : action === 'save' ? font! : null;
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(Error('Não foi possível guardar a fonte.'));
  });
}

export function createFontController(onStatus: (state: FontState) => void) {
  const installed = true;
  const enabled = true;
  let busy = false;
  let queue = Promise.resolve();
  let message = 'Personalize a fonte usando arquivos TTF, OTF, WOFF ou WOFF2 (até 10 MB).';
  const selected = new Map<FontRole, FontRecord>();
  const faces = new Map<FontRole, FontFace>();

  const syncCustomAttr = () => {
    if (selected.size > 0) {
      document.documentElement.dataset.customFont = 'true';
    } else {
      delete document.documentElement.dataset.customFont;
    }
  };

  const emit = () => {
    const selectedNames: Partial<Record<FontRole, string>> = {};
    for (const role of FONT_ROLES as FontRole[]) {
      const rec = selected.get(role);
      if (rec) selectedNames[role] = rec.name;
    }
    syncCustomAttr();
    onStatus({ installed, enabled, busy, message, selectedNames });
  };

  const fileOp = (role: FontRole, action: string, font?: FontRecord) =>
    tauriService.isNative ? tauriService.fontFile(role, action, font ?? null) : browserFile(role, action, font);

  const resetStyle = (role: FontRole) => {
    const previous = faces.get(role);
    if (previous) document.fonts.delete(previous);
    faces.delete(role);
    document.documentElement.style.removeProperty(`--font-${role}`);
  };

  async function loadFace(role: FontRole, font: FontRecord) {
    const bytes = decodeFont(font.data);
    validateFontFile(font.name, bytes);
    const descriptors: FontFaceDescriptors =
      role === 'title'
        ? { weight: '100 900' }
        : role === 'subtitle'
          ? { weight: '100 900' }
          : { weight: '100 900' };
    const face = new FontFace(`JanusCustom_${role}`, bytes.buffer, descriptors);
    await face.load();
    return face;
  }

  function applyFace(role: FontRole, face: FontFace) {
    resetStyle(role);
    document.fonts.add(face);
    faces.set(role, face);
    document.documentElement.style.setProperty(`--font-${role}`, `"${face.family}",${defaultFamily}`);
  }

  async function sync() {
    for (const role of FONT_ROLES as FontRole[]) {
      resetStyle(role);
      selected.delete(role);
      try {
        const stored = await fileOp(role, 'load');
        if (stored) {
          selected.set(role, stored);
          applyFace(role, await loadFace(role, stored));
        }
      } catch {
        message = `Não foi possível carregar ${FONT_ROLE_LABELS[role].toLowerCase()}. Selecione outro arquivo.`;
      }
    }
    emit();
  }

  async function init() {
    try {
      await sync();
    } catch (error) {
      message = String(error);
      emit();
    }
  }

  async function operate(_action: 'install' | 'toggle' | 'remove') {
    await sync();
  }

  function selectFont(role: FontRole, picked: File) {
    queue = queue.then(async () => {
      busy = true;
      emit();
      try {
        if (picked.size > 10 * 1024 * 1024) throw Error('Escolha uma fonte de até 10 MB.');
        const bytes = new Uint8Array(await picked.arrayBuffer());
        validateFontFile(picked.name, bytes);
        const font: FontRecord = { name: picked.name, data: encodeFont(bytes) };
        // Apply across all system roles automatically when body/title is selected
        const targetRoles: FontRole[] = role === 'body' ? (['title', 'subtitle', 'body'] as FontRole[]) : [role];
        for (const r of targetRoles) {
          const pending = await loadFace(r, font);
          await fileOp(r, 'save', font);
          selected.set(r, font);
          applyFace(r, pending);
        }
        message = 'Fonte aplicada em todo o sistema.';
      } catch (error) {
        message = String(error);
      } finally {
        busy = false;
        emit();
      }
    });
    return queue;
  }

  function restoreFont(role: FontRole) {
    queue = queue.then(async () => {
      busy = true;
      emit();
      try {
        const targetRoles: FontRole[] = role === 'body' ? (['title', 'subtitle', 'body'] as FontRole[]) : [role];
        for (const r of targetRoles) {
          await fileOp(r, 'reset');
          selected.delete(r);
          resetStyle(r);
        }
        message = 'Fonte padrão restaurada.';
      } catch (error) {
        message = String(error);
      } finally {
        busy = false;
        emit();
      }
    });
    return queue;
  }

  return { init, operate, selectFont, restoreFont };
}
