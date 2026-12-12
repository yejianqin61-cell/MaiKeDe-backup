import csv, json, os
import openpyxl
d = r"C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx"
hdr = ["Product Handle","Product Title","Product Description","Product Status","Product Metadata","Product Category 1","Product Category 2","Variant Title","Variant SKU","Variant Option 1 Name","Variant Option 1 Value","Variant Price USD"]
rows = []
for h, t, tz, p, pre in [("maikede-b2x-ember-coat","Ember Sample Coat","ä½™çƒ¬æ ·å“å¤–å¥—","41.00","MKD-B2X-EMB"),
                         ("maikede-b2x-slate-shirt","Slate Sample Shirt","çŸ³æ¿æ ·å“è¡¬è¡«","27.25","MKD-B2X-SLT")]:
    meta = {"title_en": t, "title_zh": tz, "description_en": "Sample product for the Excel import acceptance.", "description_zh": "Excel å¯¼å…¥éªŒæ”¶ç”¨æ ·å“å•†å“ã€‚"}
    for s in ("M","L"):
        rows.append([h, t, "Sample product for the Excel import acceptance.", "published", json.dumps(meta, ensure_ascii=False), "{{category:Workwear}}", "{{category:Jackets}}", f"{t} {s}", f"{pre}-{s}", "Size", s, p])
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Products"
ws.append(hdr)
for r in rows: ws.append(r)
path = os.path.join(d, "xlsx-fresh-products.xlsx")
wb.save(path)
print("saved", path, os.path.getsize(path))
