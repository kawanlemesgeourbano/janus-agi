import math
import re
from collections import Counter


def _clean(value):
    from qgis.core import QgsVariantUtils
    return "" if QgsVariantUtils.isNull(value) else str(value).strip()


def _cadastro(source, cfg):
    from qgis.core import Qgis, QgsFeatureRequest, QgsSpatialIndex, QgsPointXY, QgsRectangle
    fields = source.fields().names()
    id_field = cfg["id"]
    required = cfg.get("required", [])
    block = cfg.get("block", "")
    names = list(dict.fromkeys([id_field, *required] + ([block] if block else [])))
    if not id_field or any(f not in fields for f in names):
        raise ValueError("Confira os campos e o ID_SHAPE da camada.")
    digits = int(cfg.get("digits", 3))
    tolerance = float(cfg.get("tolerance", 0))
    if not 1 <= digits <= 12 or not math.isfinite(tolerance) or tolerance < 0:
        raise ValueError("Dígitos ou tolerância inválidos.")
    pattern = re.compile(r"QD\s*([0-9]+)")
    topology = bool(cfg.get("topology"))
    geometry = topology or bool(cfg.get("geometry"))
    request = QgsFeatureRequest().setSubsetOfAttributes(names, source.fields())
    if not geometry:
        request.setFlags(Qgis.FeatureRequestFlag.NoGeometry)
        request.setSubsetOfAttributes(names, source.fields())
    ids, problems, shapes = {}, {}, {}
    index = QgsSpatialIndex() if topology else None

    def flag(fid, message):
        problems.setdefault(fid, []).append(message)

    for feat in source.getFeatures(request):
        fid = feat.id()
        ids[fid] = _clean(feat[id_field])
        if not ids[fid]:
            flag(fid, "ID_SHAPE vazio")
        for name in required:
            if not _clean(feat[name]):
                flag(fid, name + " vazio")
        if block:
            value = _clean(feat[block])
            match = pattern.fullmatch(value)
            if not value:
                if block not in required:
                    flag(fid, block + " vazio")
            elif not match:
                flag(fid, block + ": esperado QD + número, encontrado " + value[:80])
            elif len(match[1]) != digits:
                flag(fid, f"{block}: esperado QD + {digits} dígitos, encontrado {value[:80]}")
        if not geometry:
            continue
        geom = feat.geometry()
        if geom.isNull() or geom.isEmpty():
            flag(fid, "Geometria vazia")
        elif not geom.isGeosValid():
            flag(fid, "Geometria inválida (GEOS)")
        elif topology:
            shapes[fid] = geom
            index.addFeature(feat)
    search = str(cfg.get("lookup", "")).strip()
    if search:
        def same(code):
            return code == search or (re.fullmatch(r"[0-9]+\.0+", code) and code.split(".")[0] == search)
        return {"total": len(ids), "rows": [
            {"id": code, "fid": str(fid), "issues": []}
            for fid, code in ids.items() if same(code)
        ]}
    counts = Counter(ids.values())
    for fid, code in ids.items():
        if code and counts[code] > 1:
            flag(fid, "ID_SHAPE repetido")
    if topology:
        # A vertex on a neighbour's edge needs a corresponding node.
        for fid, geom in shapes.items():
            box = geom.boundingBox()
            box.grow(tolerance)
            points = [QgsPointXY(v) for v in geom.vertices()]
            for other in index.intersects(box):
                if other == fid:
                    continue
                neighbour = shapes[other]
                bounds = neighbour.boundingBox()
                bounds.grow(tolerance)
                for pt in points:
                    if not bounds.contains(pt):
                        continue
                    dist, _, _, _ = neighbour.closestSegmentWithContext(pt, 0.0)
                    if dist < 0 or dist > tolerance ** 2:
                        continue
                    vertex = neighbour.closestVertex(pt)[-1]
                    if vertex <= 0:
                        continue
                    ref = ids[other] or f"FID {other}"
                    label = "Vértice sem nó correspondente" if dist == 0 else "Vértice próximo sem encaixe"
                    flag(fid, f"{label} em {ref} · X {pt.x():.9f}, Y {pt.y():.9f}")
                    break
    return {"total": len(ids), "rows": [
        {"id": ids[fid], "fid": str(fid), "issues": issues}
        for fid, issues in problems.items()
    ]}


def _prepare_cadastro(project, iface, action, cfg):
    from qgis.core import QgsVectorLayer, QgsVectorLayerFeatureSource, QgsUnitTypes
    if action == "layers":
        return {"layers": [
            {"key": layer.id(), "name": layer.name(), "fields": layer.fields().names(),
             "count": int(layer.featureCount()), "crs": layer.crs().authid(),
             "units": QgsUnitTypes.toString(layer.crs().mapUnits()) if layer.crs().isValid() else ""}
            for layer in project.mapLayers().values()
            if isinstance(layer, QgsVectorLayer) and layer.isValid()
        ]}
    layer = project.mapLayer(cfg["layer"])
    if not isinstance(layer, QgsVectorLayer):
        raise ValueError("Atualize a lista de camadas.")
    if action == "zoom":
        feat = layer.getFeature(int(cfg["fid"]))
        if not feat.isValid() or _clean(feat[cfg["id"]]) != cfg["code"] or feat.geometry().isEmpty():
            raise ValueError("Feição mudou ou não tem geometria. Repita a análise.")
        iface.mapCanvas().zoomToFeatureIds(layer, [feat.id()])
        canvas = iface.mapCanvas()
        if 0 < canvas.scale() < 250:
            canvas.zoomScale(250)
        iface.mapCanvas().flashFeatureIds(layer, [feat.id()])
        return {"ok": True}
    if action != "audit":
        raise ValueError("Operação desconhecida.")
    if cfg.get("topology") and float(cfg.get("tolerance", 0)) and not layer.crs().isValid():
        raise ValueError("Defina o SRC no QGIS antes de usar tolerância.")
    return QgsVectorLayerFeatureSource(layer)
