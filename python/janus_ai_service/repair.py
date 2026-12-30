"""Build and validate a fresh venv at its permanent location. Never mutate the old one."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import venv


def check():
    import diagnostics
    libs = diagnostics.collect_environment_diagnostics()["libraries"]
    failures = [v["detail"] for v in libs.values() if not v["healthy"]]
    if failures:
        raise RuntimeError(" | ".join(failures))
    import geopandas as gpd
    from shapely.geometry import box
    with tempfile.TemporaryDirectory() as tmp:
        frame = gpd.GeoDataFrame({"lote": [1]}, geometry=[box(0, 0, 10, 10)], crs=31982)
        for ext in ("shp", "gpkg"):
            path = Path(tmp) / ("lotes." + ext)
            frame.to_file(path, engine="pyogrio")
            loaded = gpd.read_file(path, engine="pyogrio")
            if len(loaded) != 1 or loaded.area.iloc[0] != 100:
                raise RuntimeError("Falha no teste " + ext)


def build(dest):
    if not (3, 11) <= sys.version_info[:2] <= (3, 13) or sys.maxsize <= 2**32:
        raise RuntimeError("Selecione Python 64 bits 3.11 a 3.13.")
    dest.mkdir(exist_ok=False)
    try:
        venv.EnvBuilder(with_pip=True).create(dest)
        exe = dest / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        pip = [exe, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check"]
        subprocess.run([*pip, "install", "--no-input", "--only-binary=:all:", "-r",
                        Path(__file__).with_name("requirements.txt")], check=True, timeout=1200)
        subprocess.run([*pip, "check"], check=True, timeout=90)
        subprocess.run([exe, "-E", "-s", __file__, "--check"], check=True, timeout=180)
    except BaseException:
        shutil.rmtree(dest, ignore_errors=True)
        raise


if __name__ == "__main__":
    if sys.argv[1] == "--check":
        check()
    else:
        build(Path(sys.argv[1]))
