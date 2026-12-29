import json
import pathlib
import zipfile


source = pathlib.Path("dist")
version = json.loads(pathlib.Path("package.json").read_text(encoding="utf-8"))["version"]
output = pathlib.Path(f"../web/client/public/releases/smartaihub-companion-extension-{version}.zip")
output.parent.mkdir(parents=True, exist_ok=True)

with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(item for item in source.rglob("*") if item.is_file()):
        relative_path = path.relative_to(source).as_posix()
        info = zipfile.ZipInfo(relative_path, date_time=(1980, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
