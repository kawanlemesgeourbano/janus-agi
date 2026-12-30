// Returned bytes are four LE i32 coordinates followed by top-down RGBA pixels.
// Calibration reads one monitor. Subsequent requests are limited to the selected crop.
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
