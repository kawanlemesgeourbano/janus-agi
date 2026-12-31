use std::{fs, path::{Path, PathBuf}};
use crate::updates::normal_file;

const COMPANION_ENTRIES: [&str; 10] = [
    ".janus",
    "WebView2Loader.dll",
    "CREDITS.md",
    "LICENSE-ASSETS.md",
    "LICENSE-COUCOU",
    "LICENSE-FONTS.txt",
    "THIRD-PARTY-NOTICES.txt",
    "LEIA-ME.txt",
    ".janus-update",
    "dados",
];

// Keep virtual environments at their original location. Python launchers contain absolute paths.
pub fn runtime_dir() -> Option<PathBuf> {
    platform_user_base().map(|d| d.join("Janus/dados/plugins/janus-ai"))
}

fn stage_data(from: &Path, to: &Path, relative: &Path) -> Result<(), String> {
    normal_file(from)?;
    fs::create_dir(to).map_err(|e| e.to_string())?;
    if !from.exists() { return Ok(()); }
    for item in fs::read_dir(from).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let name = item.file_name();
        let source = item.path();
        let dest = to.join(&name);
        if relative == Path::new("plugins/janus-ai") &&
            (name == "venv" || name.to_string_lossy().starts_with("venv-") || name == "service") {
            continue;
        }
        normal_file(&source)?;
        if source.is_dir() {
            stage_data(&source, &dest, &relative.join(name))?;
        } else if source.is_file() {
            let count = fs::copy(&source, &dest).map_err(|e| e.to_string())?;
            if count != source.metadata().map_err(|e| e.to_string())?.len() {
                return Err("Cópia incompleta dos dados.".into());
            }
        }
    }
    Ok(())
}

fn local_documents() -> Option<PathBuf> {
    if !cfg!(windows) || crate::updates::is_probe() {return None;}
    let home = PathBuf::from(std::env::var_os("USERPROFILE")?);
    let docs = home.join("Documents");
    normal_file(&docs).ok()?;
    let janus = docs.join("Janus");
    normal_file(&janus).ok()?;
    Some(janus)
}

fn resolve_root() -> Result<PathBuf,String> {
    if let Some(dir) = platform_user_base() {
        if let Some(base) = local_documents() {
            let target = base.join("dados");
            normal_file(&target)?;
            if target.join(".janus-local-v1").is_file() {return Ok(target);}
            if !target.exists() && fs::create_dir_all(&base).is_ok() {
                let staging = base.join(format!(".migracao-{}",std::process::id()));
                let old = dir.join("Janus/dados");
                let copied = stage_data(&old,&staging,Path::new("")).and_then(|_| {
                    fs::write(staging.join(".janus-local-v1"),b"1").map_err(|e| e.to_string())?;
                    fs::rename(&staging,&target).map_err(|e| e.to_string())
                });
                if copied.is_ok() {return Ok(target);}
            }
        }
        let root = dir.join("Janus").join("dados");
        normal_file(&root)?;
        fs::create_dir_all(&root).map_err(|_| "Não foi possível criar a pasta de dados do usuário")?;
        return Ok(root);
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let root = exe.parent().ok_or("Pasta do aplicativo indisponível")?.join("dados");
    normal_file(&root)?;
    fs::create_dir_all(&root).map_err(|_| "Não foi possível criar a pasta de dados")?;
    Ok(root)
}

pub fn user_data_root() -> Result<PathBuf, String> {
    static ROOT: std::sync::OnceLock<Result<PathBuf,String>> = std::sync::OnceLock::new();
    ROOT.get_or_init(resolve_root).clone()
}

fn platform_user_base() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(local));
        }
        if let Some(roaming) = std::env::var_os("APPDATA").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(roaming));
        }
        None
    }
    #[cfg(not(windows))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(xdg));
        }
        std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(|h| PathBuf::from(h).join(".local").join("share"))
    }
}

pub fn settings_file() -> Result<PathBuf, String> {
    Ok(user_data_root()?.join("preferencias.json"))
}

pub fn plugins_dir() -> Result<PathBuf, String> {
    let dir = user_data_root()?.join("plugins");
    normal_file(&dir)?;
    fs::create_dir_all(&dir).map_err(|_| "Não foi possível salvar plugins na pasta do usuário")?;
    Ok(dir)
}

pub fn modules_dir() -> Result<PathBuf, String> {
    let dir = plugins_dir()?.join("modules");
    normal_file(&dir)?;
    fs::create_dir_all(&dir).map_err(|_| "Não foi possível preparar a pasta de módulos de plugins")?;
    Ok(dir)
}

pub fn janus_ai_dir() -> Result<PathBuf, String> {
    let dir = plugins_dir()?.join("janus-ai");
    normal_file(&dir)?;
    fs::create_dir_all(&dir).map_err(|_| "Não foi possível preparar a pasta do plugin JanusAI")?;
    Ok(dir)
}

/// Copies any legacy `<exe_dir>/dados` files into the user-level data folder without overwriting newer data.
pub fn migrate_legacy_data() {
    let Ok(exe) = std::env::current_exe() else { return; };
    let Some(exe_dir) = exe.parent() else { return; };
    let legacy = exe_dir.join("dados");
    let Ok(target) = user_data_root() else { return; };
    if legacy == target || !legacy.exists() || normal_file(&legacy).is_err() {
        return;
    }
    copy_missing_tree(&legacy, &target);
}

fn copy_missing_tree(src: &Path, dst: &Path) {
    let Ok(entries) = fs::read_dir(src) else { return; };
    let _ = fs::create_dir_all(dst);
    for entry in entries.flatten() {
        let from = entry.path();
        if normal_file(&from).is_err() {
            continue;
        }
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_missing_tree(&from, &to);
        } else if !to.exists() {
            if fs::copy(&from, &to).is_ok() {
                unhide_path(&to);
            }
        }
    }
}

/// Marks a file or directory with the Windows HIDDEN attribute (no admin rights required).
#[cfg(windows)]
pub fn hide_path(path: &Path) {
    use std::os::windows::ffi::OsStrExt;
    use windows::{
        core::PCWSTR,
        Win32::Storage::FileSystem::{GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, INVALID_FILE_ATTRIBUTES},
    };
    if !path.exists() {
        return;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        let attrs = GetFileAttributesW(PCWSTR(wide.as_ptr()));
        if attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_HIDDEN.0) == 0 {
            let _ = SetFileAttributesW(PCWSTR(wide.as_ptr()), windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(attrs | FILE_ATTRIBUTE_HIDDEN.0));
        }
    }
}

#[cfg(not(windows))]
pub fn hide_path(_path: &Path) {}

/// Clears Windows HIDDEN and READONLY flags before overwriting, copying over, or removing a file.
#[cfg(windows)]
pub fn unhide_path(path: &Path) {
    use std::os::windows::ffi::OsStrExt;
    use windows::{
        core::PCWSTR,
        Win32::Storage::FileSystem::{
            GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_NORMAL,
            FILE_ATTRIBUTE_READONLY, FILE_FLAGS_AND_ATTRIBUTES, INVALID_FILE_ATTRIBUTES,
        },
    };
    if !path.exists() {
        return;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        let attrs = GetFileAttributesW(PCWSTR(wide.as_ptr()));
        let mask = FILE_ATTRIBUTE_HIDDEN.0 | FILE_ATTRIBUTE_READONLY.0;
        if attrs != INVALID_FILE_ATTRIBUTES && (attrs & mask) != 0 {
            let cleaned = attrs & !mask;
            let next = if cleaned == 0 {
                FILE_ATTRIBUTE_NORMAL
            } else {
                FILE_FLAGS_AND_ATTRIBUTES(cleaned)
            };
            let _ = SetFileAttributesW(PCWSTR(wide.as_ptr()), next);
        }
    }
}

#[cfg(not(windows))]
pub fn unhide_path(_path: &Path) {}

/// Hides all bundled companion files next to the executable so only `Janus.exe` stays visible.
pub fn hide_companion_files() {
    let Ok(exe) = std::env::current_exe() else { return; };
    let Some(exe_dir) = exe.parent() else { return; };
    if let Some(base) = local_documents() {
        let docs = base.join("Informacoes");
        let source = exe_dir.join(".janus");
        if normal_file(&source).is_ok() && normal_file(&docs).is_ok() && fs::create_dir_all(&docs).is_ok() {
            for name in &COMPANION_ENTRIES[2..8] {
                let from = source.join(name);
                let to = docs.join(name);
                if from.is_file() && normal_file(&from).is_ok() && !to.exists() && fs::copy(from,&to).is_ok() {
                    unhide_path(&to);
                }
            }
        }
    }
    for name in COMPANION_ENTRIES {
        let path = exe_dir.join(name);
        if path.exists() {
            hide_path(&path);
        }
    }
}

#[cfg(test)]
mod migration_tests {
    use super::*;
    #[test]
    fn migration_preserves_source_and_skips_python_runtime() {
        let base = std::env::temp_dir().join(format!("janus-migration-test-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let old = base.join("old");
        let new = base.join("new");
        let plugin = old.join("plugins/janus-ai");
        fs::create_dir_all(plugin.join("venv-fixture")).unwrap();
        fs::write(plugin.join("config.json"), "{}").unwrap();
        fs::write(old.join("preferencias.json"), "exemplo").unwrap();
        stage_data(&old,&new,Path::new("")).unwrap();
        assert_eq!(fs::read(new.join("preferencias.json")).unwrap(),fs::read(old.join("preferencias.json")).unwrap());
        assert!(new.join("plugins/janus-ai/config.json").is_file());
        assert!(!new.join("plugins/janus-ai/venv-fixture").exists());
        assert!(stage_data(&old,&new,Path::new("")).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
