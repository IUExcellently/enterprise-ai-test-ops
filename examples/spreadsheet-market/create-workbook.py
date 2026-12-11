"""从独立合成 CSV 生成可重现的 Excel 夹具。只写给定的新文件，不覆盖。"""
import csv
import io
import json
import pathlib
import sys
import zipfile
from xml.sax.saxutils import escape

if len(sys.argv) != 3:
    sys.exit("用法：python3 create-workbook.py <新工作簿.xlsx> <新映射.json>")
root = pathlib.Path(__file__).resolve().parent
workbook, mapping = map(pathlib.Path, sys.argv[1:])
ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
pkg = "http://schemas.openxmlformats.org/package/2006"
with (root / "cases.csv").open(encoding="utf-8", newline="") as source:
    rows = list(csv.reader(source))

def worksheet(records):
    xml_rows = []
    for i, row in enumerate(records, 1):
        cells = "".join(
            f'<c r="{chr(65+j)}{i}" t="inlineStr"><is><t xml:space="preserve">{escape(value)}</t></is></c>'
            for j, value in enumerate(row)
        )
        xml_rows.append(f'<row r="{i}">{cells}</row>')
    return f'<worksheet xmlns="{ns}"><sheetData>{"".join(xml_rows)}</sheetData></worksheet>'

parts = {
    "[Content_Types].xml": f'<Types xmlns="{pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{pkg}/relationships"><Relationship Id="r1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets><sheet name="市场" sheetId="1" r:id="r1"/><sheet name="说明" sheetId="2" r:id="r2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{pkg}/relationships"><Relationship Id="r1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="{rel}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": worksheet(rows),
    "xl/worksheets/sheet2.xml": worksheet([["合成用途", "不包含企业数据"]]),
}
blob = io.BytesIO()
with zipfile.ZipFile(blob, "w", zipfile.ZIP_STORED) as archive:
    for name, content in sorted(parts.items()):
        archive.writestr(zipfile.ZipInfo(name, (2026, 12, 11, 0, 0, 0)), content.encode("utf-8"))
data = json.loads((root / "mapping.json").read_text(encoding="utf-8"))
data["sheet"] = "市场"
with workbook.open("xb") as f:
    f.write(blob.getvalue())
with mapping.open("x", encoding="utf-8") as f:
    f.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
