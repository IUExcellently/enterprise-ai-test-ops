/** 固定解释程序，无 shell、无临时文件；输入只是工作簿字节。 */
export const XLSX_READER = String.raw `import sys, io, json, re, posixpath, zipfile
from xml.etree import ElementTree as ET

def need(x):
    if not x:
        raise ValueError("unsupported workbook")

def parse(data):
    need(sys.version_info >= (3, 8) and 0 < len(data) <= 4194304)
    z = zipfile.ZipFile(io.BytesIO(data))
    infos = z.infolist()
    need(0 < len(infos) <= 256)
    names = set()
    total = 0
    for item in infos:
        path = item.filename
        need(item.orig_filename == path and path.isascii() and len(path) <= 220)
        parts = path.rstrip("/").split("/")
        need(all(re.fullmatch(r"[A-Za-z0-9_.\[\]-]+", p) and p not in (".", "..") for p in parts))
        need(path.lower() not in names)
        names.add(path.lower())
        need(not (item.flag_bits & 1) and item.compress_type in (0, 8))
        need((item.external_attr >> 16) & 0o170000 != 0o120000)
        need(item.file_size <= 2097152)
        total += item.file_size
        need(total <= 8388608)
        need(not any(s in path.lower() for s in ("vbaproject", "externallinks/", "embeddings/", "activex/", "macrosheets/", "connections.xml", "querytables/")))
    sheets_ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    rel_ns = "{http://schemas.openxmlformats.org/package/2006/relationships}"
    doc_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    typ_ns = "{http://schemas.openxmlformats.org/package/2006/content-types}"
    def xml(path):
        s = z.read(path).decode("utf-8-sig", "strict")
        need("\x00" not in s and "<!DOCTYPE" not in s and "<!ENTITY" not in s)
        need(s.count("<") <= 120000)
        return ET.fromstring(s)
    ct = xml("[Content_Types].xml")
    need(ct.tag == typ_ns+"Types")
    types = {t.get("PartName"):t.get("ContentType","") for t in ct.findall(typ_ns+"Override")}
    need(types.get("/xl/workbook.xml") == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")
    need(not any("macroenabled" in t.get("ContentType","").lower() or "vba" in t.get("ContentType","").lower() for t in ct))
    relationships = {}
    for i in infos:
        if i.filename.endswith(".rels"):
            rels = xml(i.filename)
            need(rels.tag == rel_ns+"Relationships")
            ids = set()
            for rel in rels:
                need(rel.tag == rel_ns+"Relationship" and rel.get("TargetMode","Internal") == "Internal")
                key,target,kind = rel.get("Id",""),rel.get("Target",""),rel.get("Type","")
                need(key and key not in ids and target and not any(c in target for c in "\\:#?%") and not target.startswith("//"))
                ids.add(key)
                if i.filename == "xl/_rels/workbook.xml.rels":
                    path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else posixpath.join("xl",target))
                    need(path.startswith("xl/"))
                    relationships[key] = (kind,path)
    wb = xml("xl/workbook.xml")
    need(wb.tag == sheets_ns+"workbook")
    ss = [p for k,p in relationships.values() if k == doc_ns+"/sharedStrings"]
    need(len(ss) <= 1)
    def text_run(el):
        chunks=[]
        for child in el:
            if child.tag == sheets_ns+"t":
                chunks.append(child.text or "")
            elif child.tag == sheets_ns+"r":
                chunks.extend(t.text or "" for t in child.findall(sheets_ns+"t"))
        value = "".join(chunks)
        need(len(value) <= 32767)
        return value
    strings=[]
    if ss:
        sst = xml(ss[0])
        need(sst.tag == sheets_ns+"sst")
        strings=[text_run(el) for el in sst.findall(sheets_ns+"si")]
        need(len(strings) <= 16000)
    def coord(ref):
        m=re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]{0,5})",ref)
        need(m)
        col=0
        for ch in m[1]: col=col*26+ord(ch)-64
        row=int(m[2]); need(col <= 128 and row <= 50000)
        return row,col
    sheets=wb.find(sheets_ns+"sheets")
    need(sheets is not None and 0 < len(sheets) <= 32)
    out=[]; seen=set(); paths=set(); slots=0; text_chars=0
    for sheet in sheets:
        name=sheet.get("name",""); key=sheet.get("{"+doc_ns+"}id","")
        need(sheet.tag == sheets_ns+"sheet" and 0<len(name)<=31 and name.casefold() not in seen)
        need(key in relationships)
        kind,path=relationships[key]
        need(kind == doc_ns+"/worksheet" and path not in paths)
        paths.add(path); seen.add(name.casefold())
        root=xml(path)
        need(root.tag == sheets_ns+"worksheet" and root.find(".//"+sheets_ns+"f") is None)
        rows=root.find(sheets_ns+"sheetData"); need(rows is not None)
        parsed=[]; last=0
        for r in rows:
            need(r.tag == sheets_ns+"row" and re.fullmatch(r"[1-9][0-9]{0,4}",r.get("r","")))
            index=int(r.get("r")); need(last < index <= 50000); last=index; values=[]
            for cell in r:
                need(cell.tag == sheets_ns+"c")
                row,col=coord(cell.get("r","")); need(row==index and col>len(values))
                typ=cell.get("t","n"); val=cell.findtext(sheets_ns+"v","")
                if typ=="inlineStr":
                    inline=cell.find(sheets_ns+"is"); need(inline is not None); val=text_run(inline)
                elif typ=="s":
                    need(re.fullmatch(r"[0-9]{1,6}",val) and int(val)<len(strings)); val=strings[int(val)]
                elif typ in ("n","b","d","str"):
                    pass
                else: raise ValueError()
                need(len(val)<=32767)
                text_chars+=len(val); need(text_chars<=1048576)
                slots+=col-len(values); need(slots<=100000)
                values.extend([""]*(col-len(values)-1)); values.append(val)
            if values: parsed.append({"row":index,"values":values})
        merges=[]
        for m in root.findall(sheets_ns+"mergeCells/"+sheets_ns+"mergeCell"):
            ref=m.get("ref",""); ends=ref.split(":"); need(len(ends)==2 and len(merges)<2048)
            r1,c1=coord(ends[0]); r2,c2=coord(ends[1]); need(r1<=r2 and c1<=c2)
            merges.append(ref)
        out.append({"name":name,"rows":parsed,"merges":merges})
    return out

try:
    result=parse(sys.stdin.buffer.read(4194305))
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False,separators=(",",":")).encode("utf-8"))
except Exception:
    sys.exit(2)`;
