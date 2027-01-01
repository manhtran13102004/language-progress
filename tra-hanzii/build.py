"""Đóng gói extension thành .vsix. Cài: code --install-extension <file>.vsix --force"""
import json, sys, zipfile
from pathlib import Path

root = Path(__file__).resolve().parent
p = json.loads((root / "package.json").read_text(encoding="utf-8"))
out = Path(sys.argv[1] if len(sys.argv) > 1 else root) / f"{p['name']}-{p['version']}.vsix"
manifest = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="en-US" Id="{p['name']}" Version="{p['version']}" Publisher="{p['publisher']}"/>
<DisplayName>{p['displayName']}</DisplayName><Description>{p['description']}</Description>
<Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="{p['engines']['vscode']}"/></Properties></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>'''
types = '''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="js" ContentType="application/javascript"/><Default Extension="txt" ContentType="text/plain"/><Default Extension="css" ContentType="text/css"/><Default Extension="png" ContentType="image/png"/><Default Extension="vsixmanifest" ContentType="text/xml"/></Types>'''
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("extension.vsixmanifest", manifest)
    z.writestr("[Content_Types].xml", types)
    for f in ("package.json", "extension.js", "theme.js", "fill.js", "context.js", "thanh-phan.json", "nhat.json", "nghia.txt", "resources/hanzii.png"):
        z.write(root / f, "extension/" + f)
    # Dùng chung màu và cách đổi nền với tiện ích Cốc Cốc; sửa ở đó rồi đóng gói lại.
    for f in ("mau.css", "content.js"):
        z.write(root.parent / "doi-nen/nen-sang/hanzii-theo-windows" / f, "extension/hanzii/" + f)
print(out)
