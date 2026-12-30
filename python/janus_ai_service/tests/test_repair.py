import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from janus_ai_service import repair, tools, orchestrator


class RegressionTests(unittest.TestCase):
    def test_preserve_old_venv(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = Path(tmp) / "venv"
            old.mkdir()
            wrong = old / "mod.cp315-win_amd64.pyd"
            wrong.write_bytes(b"fixture")
            with self.assertRaises(FileExistsError):
                repair.build(old)
            with patch.object(repair.venv.EnvBuilder, "create", side_effect=PermissionError):
                with self.assertRaises(PermissionError):
                    repair.build(old.parent / "new")
            self.assertFalse((old.parent / "new").exists())
            self.assertEqual(wrong.read_bytes(), b"fixture")

    def test_two_fields_corrupt_ring(self):
        import numpy, shapely, struct
        # WKB polygon with one ring containing only two positions.
        bad = struct.pack("<BIII4d", 1, 3, 1, 2, 0, 0, 1, 1)
        ok = shapely.to_wkb(shapely.box(0, 0, 10, 10))
        batch = ({"fields": numpy.array(["id","label"])}, [21,22], [bad,ok], [[1,2],["a","b"]])
        with patch("pyogrio.raw.read", return_value=batch):
            result = tools._load_vector_per_feature_fallback(Path("test.shp"), None, shapely)
        bad_row, good = result["features"]
        self.assertIn("_load_error",bad_row)
        self.assertEqual(bad_row["id"],21)
        self.assertEqual(good["properties"]["label"],"b")
        self.assertEqual(good["geometry"]["type"],"Polygon")

    def test_summary_consent_and_limit(self):
        from geoagent.core.registry import GeoToolRegistry
        reg = GeoToolRegistry()
        self.assertEqual(orchestrator.selected_tools({},reg),[])
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"lotes.geojson"
            feat = {"type":"Feature","properties":{"owner":"private"},"geometry":None}
            path.write_text(json.dumps({"type":"FeatureCollection","features":[feat,feat]}))
            fn, = orchestrator.selected_tools({"source_path":str(path)},reg)
            with patch.object(tools,"MAX_FEATURES_RETURNED",1):
                result = fn(operacao="count_features")
                self.assertFalse(json.loads(result)["is_complete"])
                self.assertNotIn("private",result)
                self.assertNotIn(str(path),result)
                self.assertIn("indisponível",fn(operacao="export_results"))
