// Returned bytes are four LE i32 coordinates followed by top-down RGBA pixels.
// Supports both monitor/crop calibration and automatic GeoSystem / target window capture.

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisionWindowInfo {
    pub hwnd: isize,
    pub title: String,
    pub class_name: String,
    pub rect: [i32; 4],
    pub is_geosystem: bool,
    pub has_vincular_cadastro: bool,
    pub inner_rect: Option<[i32; 4]>,
}

#[cfg(windows)]
fn normalize_ascii_fold(input: &str) -> String {
    input
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ã' | 'â' | 'ä' | 'Á' | 'À' | 'Ã' | 'Â' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'õ' | 'ô' | 'ö' | 'Ó' | 'Ò' | 'Õ' | 'Ô' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            other => other.to_ascii_lowercase(),
        })
        .collect()
}

#[cfg(windows)]
fn is_geosystem_label(folded: &str) -> bool {
    folded.contains("geosystem")
        || folded.contains("geo system")
        || folded.contains("geosys")
        || folded.contains("vincular cadastro")
}

#[cfg(windows)]
unsafe fn read_hwnd_text(hwnd: windows::Win32::Foundation::HWND) -> String {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowTextLengthW, GetWindowTextW};
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; (len as usize) + 2];
    let copied = GetWindowTextW(hwnd, &mut buf);
    if copied <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..copied as usize]).trim().to_string()
}

#[cfg(windows)]
unsafe fn read_hwnd_class(hwnd: windows::Win32::Foundation::HWND) -> String {
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let mut buf = [0u16; 128];
    let copied = GetClassNameW(hwnd, &mut buf);
    if copied <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..copied as usize]).trim().to_string()
}

#[cfg(windows)]
unsafe fn enumerate_visible_windows() -> Vec<VisionWindowInfo> {
    use windows::core::BOOL;
    use windows::Win32::{
        Foundation::{HWND, LPARAM, RECT},
        UI::WindowsAndMessaging::{
            EnumChildWindows, EnumWindows, GetWindowRect, GetWindowThreadProcessId, IsIconic,
            IsWindowVisible,
        },
    };

    struct ChildScan {
        found_geosystem: bool,
        found_vincular: bool,
        vincular_rect: Option<[i32; 4]>,
    }

    unsafe extern "system" fn enum_child_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let scan = &mut *(lparam.0 as *mut ChildScan);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let text = read_hwnd_text(hwnd);
        if !text.is_empty() {
            let folded = normalize_ascii_fold(&text);
            if is_geosystem_label(&folded) {
                scan.found_geosystem = true;
            }
            if folded.contains("vincular cadastro") {
                scan.found_vincular = true;
                let mut rc = RECT::default();
                if GetWindowRect(hwnd, &mut rc).is_ok() {
                    let w = rc.right - rc.left;
                    let h = rc.bottom - rc.top;
                    if w >= 180 && h >= 110 {
                        scan.vincular_rect = Some([rc.left, rc.top, w, h]);
                    }
                }
            }
        }
        BOOL(1)
    }

    unsafe extern "system" fn enum_top_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<VisionWindowInfo>);
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return BOOL(1);
        }
        let class_name = read_hwnd_class(hwnd);
        if matches!(
            class_name.as_str(),
            "Shell_TrayWnd" | "Progman" | "WorkerW" | "Windows.UI.Core.CoreWindow"
        ) {
            return BOOL(1);
        }
        let title = read_hwnd_text(hwnd);
        if title.is_empty() {
            return BOOL(1);
        }
        let mut rc = RECT::default();
        if GetWindowRect(hwnd, &mut rc).is_err() {
            return BOOL(1);
        }
        let w = rc.right - rc.left;
        let h = rc.bottom - rc.top;
        if w < 220 || h < 160 {
            return BOOL(1);
        }

        let folded_title = normalize_ascii_fold(&title);
        let mut child_scan = ChildScan {
            found_geosystem: false,
            found_vincular: folded_title.contains("vincular cadastro"),
            vincular_rect: None,
        };
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(enum_child_proc),
            LPARAM(&mut child_scan as *mut ChildScan as isize),
        );

        let is_geosystem = is_geosystem_label(&folded_title) || child_scan.found_geosystem;

        list.push(VisionWindowInfo {
            hwnd: hwnd.0 as isize,
            title,
            class_name,
            rect: [rc.left, rc.top, w, h],
            is_geosystem,
            has_vincular_cadastro: child_scan.found_vincular,
            inner_rect: child_scan.vincular_rect,
        });
        BOOL(1)
    }

    let mut windows = Vec::<VisionWindowInfo>::new();
    let _ = EnumWindows(
        Some(enum_top_proc),
        LPARAM(&mut windows as *mut Vec<VisionWindowInfo> as isize),
    );
    windows.sort_by(|a, b| {
        b.has_vincular_cadastro
            .cmp(&a.has_vincular_cadastro)
            .then_with(|| b.is_geosystem.cmp(&a.is_geosystem))
    });
    windows
}

#[tauri::command]
pub fn vision_list_windows() -> Result<Vec<VisionWindowInfo>, String> {
    #[cfg(not(windows))]
    return Ok(Vec::new());
    #[cfg(windows)]
    unsafe {
        Ok(enumerate_visible_windows())
    }
}

#[tauri::command]
pub fn vision_capture_window(
    hwnd: Option<isize>,
    title_hint: Option<String>,
    paste_target: tauri::State<'_, crate::paste::PasteTarget>,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(not(windows))]
    {
        let _ = (hwnd, title_hint, paste_target);
        return Err("A captura automática de janela requer Windows.".into());
    }
    #[cfg(windows)]
    unsafe {
        use std::sync::atomic::Ordering;
        use windows::Win32::{
            Foundation::{HWND, RECT},
            Graphics::Gdi::*,
            UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindow, IsWindowVisible},
        };

        #[link(name = "user32")]
        extern "system" {
            fn PrintWindow(
                hwnd: *mut core::ffi::c_void,
                hdc_blt: *mut core::ffi::c_void,
                n_flags: u32,
            ) -> i32;
        }

        let candidates = enumerate_visible_windows();
        let hint_folded = title_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(normalize_ascii_fold);

        let chosen: Option<VisionWindowInfo> = if let Some(h) = hwnd.filter(|&v| v != 0) {
            candidates.iter().find(|w| w.hwnd == h).cloned().or_else(|| {
                if let Some(ref hint) = hint_folded {
                    candidates
                        .iter()
                        .find(|w| normalize_ascii_fold(&w.title).contains(hint))
                        .cloned()
                } else {
                    None
                }
            })
        } else if let Some(ref hint) = hint_folded {
            candidates
                .iter()
                .find(|w| normalize_ascii_fold(&w.title).contains(hint))
                .cloned()
        } else {
            // Automatic GeoSystem discovery: prefer explicit GeoSystem / Vincular Cadastro window,
            // otherwise check the last active external foreground window (e.g. browser running GeoSystem).
            candidates
                .iter()
                .find(|w| w.is_geosystem || w.has_vincular_cadastro)
                .cloned()
                .or_else(|| {
                    let last_fg = paste_target.0.load(Ordering::Relaxed);
                    if last_fg != 0 {
                        candidates.iter().find(|w| w.hwnd == last_fg).cloned()
                    } else {
                        None
                    }
                })
        };

        let Some(win_info) = chosen else {
            return Err("Janela do GeoSystem não encontrada aberta no momento.".into());
        };

        let target_hwnd = HWND(win_info.hwnd as *mut _);
        if !IsWindow(Some(target_hwnd)).as_bool()
            || !IsWindowVisible(target_hwnd).as_bool()
            || IsIconic(target_hwnd).as_bool()
        {
            return Err("A janela selecionada está minimizada ou oculta.".into());
        }

        let mut rc = RECT::default();
        GetWindowRect(target_hwnd, &mut rc).map_err(|_| "Não foi possível obter posição da janela.")?;
        let full_w = rc.right - rc.left;
        let full_h = rc.bottom - rc.top;
        if full_w < 120 || full_h < 100 {
            return Err("Janela do GeoSystem muito pequena para leitura.".into());
        }

        // Clamp extremely large multi-monitor windows to safe pixel budget
        let w = full_w.min(3840);
        let h = full_h.min(2400);
        if (w as i64) * (h as i64) > 17_000_000 {
            return Err("Resolução da janela excede o limite de captura.".into());
        }

        let screen = GetDC(None);
        if screen.is_invalid() {
            return Err("Tela indisponível.".into());
        }
        let dc = CreateCompatibleDC(Some(screen));
        let result = (|| -> Result<Vec<u8>, String> {
            if dc.is_invalid() {
                return Err("Não foi possível iniciar captura da janela.".into());
            }
            let mut bmp = BITMAPINFO::default();
            bmp.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            };
            let mut ptr = std::ptr::null_mut();
            let image = CreateDIBSection(Some(screen), &bmp, DIB_RGB_COLORS, &mut ptr, None, 0)
                .map_err(|_| "Memória de vídeo indisponível")?;
            let old = SelectObject(dc, image.into());
            if old.is_invalid() || ptr.is_null() {
                let _ = DeleteObject(image.into());
                return Err("Falha ao preparar buffer da janela.".into());
            }

            // Try PrintWindow(PW_RENDERFULLCONTENT=2) first so Janus floating above doesn't occlude GeoSystem
            let mut captured_ok = false;
            if full_w == w && full_h == h && PrintWindow(target_hwnd.0, dc.0, 2) != 0 {
                let _ = GdiFlush();
                let raw = std::slice::from_raw_parts(ptr.cast::<u8>(), (w * h * 4) as usize);
                // Verify non-blank frame (some GPU surfaces render all-zero via PrintWindow)
                let mut non_black = 0usize;
                let stride = ((w * h * 4) as usize / 400).max(4) & !3;
                let mut idx = 0usize;
                while idx + 2 < raw.len() {
                    if raw[idx] > 8 || raw[idx + 1] > 8 || raw[idx + 2] > 8 {
                        non_black += 1;
                        if non_black >= 12 {
                            captured_ok = true;
                            break;
                        }
                    }
                    idx += stride.max(4);
                }
            }

            if !captured_ok {
                captured_ok = BitBlt(dc, 0, 0, w, h, Some(screen), rc.left, rc.top, SRCCOPY).is_ok()
                    && GdiFlush().as_bool();
            }

            let mut bytes = Vec::new();
            if captured_ok {
                let bounds = [rc.left, rc.top, w, h];
                for n in bounds {
                    bytes.extend(n.to_le_bytes());
                }
                bytes.extend_from_slice(std::slice::from_raw_parts(
                    ptr.cast::<u8>(),
                    (w * h * 4) as usize,
                ));
                for px in bytes[16..].chunks_exact_mut(4) {
                    px.swap(0, 2);
                    px[3] = 255;
                }
            }
            let _ = SelectObject(dc, old);
            let _ = DeleteObject(image.into());
            if captured_ok {
                Ok(bytes)
            } else {
                Err("Não foi possível capturar a janela do GeoSystem.".into())
            }
        })();
        if !dc.is_invalid() {
            let _ = DeleteDC(dc);
        }
        ReleaseDC(None, screen);
        result.map(tauri::ipc::Response::new)
    }
}

#[tauri::command]
pub fn vision_capture(
    monitor: Option<[i32; 4]>,
    crop: Option<[i32; 4]>,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(not(windows))]
    return Err("A captura ao vivo requer Windows.".into());
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{
            Foundation::POINT, Graphics::Gdi::*, UI::WindowsAndMessaging::GetCursorPos,
        };
        let mut pt = POINT::default();
        if let Some([x, y, _, _]) = monitor {
            pt = POINT { x, y };
        } else {
            GetCursorPos(&mut pt).map_err(|_| "Cursor indisponível")?;
        }
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(MonitorFromPoint(pt, MONITOR_DEFAULTTONULL), &mut info).as_bool() {
            return Err("Monitor indisponível. Recalibre.".into());
        }
        let r = info.rcMonitor;
        let mw = r.right - r.left;
        let mh = r.bottom - r.top;
        let bounds = [r.left, r.top, mw, mh];
        if monitor.is_some_and(|old| old != bounds) || monitor.is_some() != crop.is_some() {
            return Err("A tela mudou. Recalibre.".into());
        }
        let [x, y, w, h] = crop.unwrap_or([0, 0, mw, mh]);
        if x < 0
            || y < 0
            || w < 1
            || h < 1
            || w > mw
            || h > mh
            || x > mw - w
            || y > mh - h
            || w as i64 * h as i64 > 17_000_000
        {
            return Err("Região de tela inválida.".into());
        }
        let screen = GetDC(None);
        if screen.is_invalid() {
            return Err("Tela indisponível.".into());
        }
        let dc = CreateCompatibleDC(Some(screen));
        let result = (|| -> Result<Vec<u8>, String> {
            if dc.is_invalid() {
                return Err("Não foi possível iniciar a captura.".into());
            }
            let mut bmp = BITMAPINFO::default();
            bmp.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            };
            let mut ptr = std::ptr::null_mut();
            let image = CreateDIBSection(Some(screen), &bmp, DIB_RGB_COLORS, &mut ptr, None, 0)
                .map_err(|_| "Memória de vídeo indisponível")?;
            let old = SelectObject(dc, image.into());
            let ok = !old.is_invalid()
                && !ptr.is_null()
                && BitBlt(dc, 0, 0, w, h, Some(screen), r.left + x, r.top + y, SRCCOPY).is_ok()
                && GdiFlush().as_bool();
            let mut bytes = Vec::new();
            if ok {
                for n in bounds {
                    bytes.extend(n.to_le_bytes());
                }
                bytes.extend_from_slice(std::slice::from_raw_parts(
                    ptr.cast::<u8>(),
                    (w * h * 4) as usize,
                ));
                for px in bytes[16..].chunks_exact_mut(4) {
                    px.swap(0, 2);
                    px[3] = 255;
                }
            }
            let _ = SelectObject(dc, old);
            let _ = DeleteObject(image.into());
            if ok {
                Ok(bytes)
            } else {
                Err("Não foi possível ler a tela.".into())
            }
        })();
        if !dc.is_invalid() {
            let _ = DeleteDC(dc);
        }
        ReleaseDC(None, screen);
        result.map(tauri::ipc::Response::new)
    }
}
