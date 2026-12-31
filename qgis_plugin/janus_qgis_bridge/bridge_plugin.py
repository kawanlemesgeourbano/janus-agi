"""Pure-PyQGIS authenticated loopback bridge between QGIS Desktop and JanusAI.

Security invariants:
- Zero third-party Python dependencies (runs cleanly on any QGIS Python runtime).
- Binds strictly to 127.0.0.1 on an ephemeral port with a 256-bit random token.
- Read-only inspection endpoints only; never executes arbitrary Python code.
- Removes `~/.janus_qgis_bridge.json` cleanly when QGIS closes or plugin unloads.
"""

from __future__ import annotations

import hmac
from concurrent.futures import Future
from qgis.PyQt.QtCore import QObject, pyqtSignal, pyqtSlot
from qgis.core import QgsApplication
import json
import os
import secrets
import threading
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

SESSION_FILE = Path.home() / ".janus_qgis_bridge.json"
_audit_lock = threading.Lock()


def _serialize_layer_meta(layer: Any) -> dict[str, Any]:
    crs = layer.crs().authid() if hasattr(layer, "crs") and layer.crs().isValid() else ""
    is_vector = hasattr(layer, "featureCount")
    return {
        "id": layer.id(),
        "name": layer.name(),
        "type": "vector" if is_vector else "raster",
        "crs": crs,
        "feature_count": int(layer.featureCount()) if is_vector else 0,
        "source": layer.source() if hasattr(layer, "source") else "",
    }


def _export_vector_geojson(layer: Any, limit: int = 2000) -> dict[str, Any]:
    features: list[dict[str, Any]] = []
    field_names = [f.name() for f in layer.fields()]
    truncated = False
    for idx, feat in enumerate(layer.getFeatures()):
        if idx >= limit:
            truncated = True
            break
        geom = feat.geometry()
        geom_json = json.loads(geom.asJson()) if geom and not geom.isNull() else None
        props = {name: feat[name] for name in field_names}
        # Ensure JSON serializability for QVariant / dates
        clean_props = {
            k: (v if isinstance(v, (str, int, float, bool)) or v is None else str(v))
            for k, v in props.items()
        }
        features.append({"type": "Feature", "id": feat.id(), "properties": clean_props, "geometry": geom_json})
    crs = layer.crs().authid() if layer.crs().isValid() else "EPSG:4326"
    return {"type": "FeatureCollection", "crs": crs, "features": features, "truncated": truncated}


class _Dispatcher(QObject):
    """Keep QgsProject, layers and iterators on the QGIS GUI thread."""
    requested = pyqtSignal(object, object)

    def __init__(self):
        super().__init__()
        self.requested.connect(self.dispatch)

    @pyqtSlot(object, object)
    def dispatch(self, callback, future):
        if future.set_running_or_notify_cancel():
            try:
                future.set_result(callback())
            except Exception as exc:
                future.set_exception(exc)


class _BridgeHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, iface: Any, token: str) -> None:
        self.iface = iface
        self.token = token
        self.dispatcher = _Dispatcher()
        super().__init__(("127.0.0.1", 0), _BridgeRequestHandler)


class _BridgeRequestHandler(BaseHTTPRequestHandler):
    server: _BridgeHTTPServer

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _authorized(self) -> bool:
        provided = self.headers.get("X-Janus-Bridge-Token", "")
        return bool(provided) and hmac.compare_digest(provided.encode("utf-8"), self.server.token.encode("utf-8"))

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(HTTPStatus.UNAUTHORIZED, {"ok": False, "error": "Unauthorized"})
            return

        future = Future()
        self.server.dispatcher.requested.emit(self._query, future)
        try:
            status, payload = future.result(timeout=15)
            if status == 202:
                from .cadastro import _cadastro
                source, config = payload
                if not _audit_lock.acquire(False):
                    status, payload = 409, {"error": "Já existe uma conferência em execução."}
                else:
                    try:
                        status, payload = 200, _cadastro(source, config)
                    finally:
                        _audit_lock.release()
        except TimeoutError:
            future.cancel()
            status, payload = 503, {"ok": False, "error": "QGIS ocupado"}
        except Exception as exc:
            status, payload = 400, {"ok": False, "error": str(exc)}
        self._send_json(status, payload)

    def _query(self):
        from qgis.core import Qgis, QgsProject  # type: ignore[import-not-found]

        project = QgsProject.instance()
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        if parsed.path.startswith("/cadastro/"):
            from .cadastro import _prepare_cadastro
            action = parsed.path.split("/")[-1]
            config = json.loads(params.get("config", ["{}"])[0])
            result = _prepare_cadastro(project, self.server.iface, action, config)
            if action == "audit":
                return 202, (result, config)
            return 200, result

        if parsed.path == "/health":
            return (
                HTTPStatus.OK,
                {
                    "ok": True,
                    "qgis_version": Qgis.QGIS_VERSION,
                    "profile": Path(QgsApplication.qgisSettingsDirPath()).name,
                    "project_title": project.title() or "",
                    "project_path": project.fileName() or "",
                    "layer_count": len(project.mapLayers()),
                },
            )

        if parsed.path == "/layers":
            layers = [_serialize_layer_meta(l) for l in project.mapLayers().values()]
            return (HTTPStatus.OK, {"ok": True, "layers": layers})

        if parsed.path in ("/layer", "/layer/geojson"):
            name = (params.get("name") or [""])[0]
            matches = project.mapLayersByName(name)
            if not matches:
                return (HTTPStatus.NOT_FOUND, {"ok": False, "error": f"Camada não encontrada: {name}"})
            if len(matches) != 1:
                return HTTPStatus.CONFLICT, {"ok": False, "error": "Nome de camada ambíguo"}
            layer = matches[0]
            if parsed.path == "/layer":
                return (HTTPStatus.OK, {"ok": True, "layer": _serialize_layer_meta(layer)})
            if not hasattr(layer, "getFeatures"):
                return HTTPStatus.BAD_REQUEST, {"ok": False, "error": "Camada não vetorial"}
            limit = max(1, min(5000, int((params.get("limit") or ["2000"])[0])))
            return (HTTPStatus.OK, _export_vector_geojson(layer, limit=limit))

        return (HTTPStatus.NOT_FOUND, {"ok": False, "error": "Not found"})


class JanusQgisBridgePlugin:
    """Lifecycle wrapper loaded by QGIS Plugin Manager."""

    def __init__(self, iface: Any) -> None:
        self.iface = iface
        self._server: _BridgeHTTPServer | None = None
        self._thread: threading.Thread | None = None

    def initGui(self) -> None:  # noqa: N802
        from qgis.core import Qgis  # type: ignore[import-not-found]

        token = secrets.token_hex(32)
        self._server = _BridgeHTTPServer(self.iface, token)
        port = int(self._server.server_address[1])
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

        payload = {
            "port": port,
            "token": token,
            "pid": os.getpid(),
            "qgis_version": Qgis.QGIS_VERSION,
        }
        self._port = port
        tmp = SESSION_FILE.with_suffix(f".{os.getpid()}.tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as stream:
            json.dump(payload, stream)
        tmp.replace(SESSION_FILE)
        try:
            os.chmod(SESSION_FILE, 0o600)
        except (OSError, ValueError):
            pass

    def unload(self) -> None:
        if self._server is not None:
            try:
                self._server.shutdown()
                self._server.server_close()
            except Exception:
                pass
            self._server = None
        try:
            if SESSION_FILE.exists() and json.loads(SESSION_FILE.read_text()).get("port") == self._port:
                SESSION_FILE.unlink()
        except (OSError, ValueError):
            pass
