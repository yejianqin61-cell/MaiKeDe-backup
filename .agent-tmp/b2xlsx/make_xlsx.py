"""Build an independent, purely fictional B2 test workbook (.xlsx) plus a CSV twin.

Data is authored here (not copied from the backend fixture) so the acceptance run
does not depend on the backend's own sample.
"""
import csv
import json
import os

import openpyxl

OUT_DIR = r"C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx"
XLSX = os.path.join(OUT_DIR, "xlsx-accept-products.xlsx")
CSV = os.path.join(OUT_DIR, "xlsx-accept-products.csv")

HEADER = [
    "Product Handle",
    "Product Title",
    "Product Description",
    "Product Status",
    "Product Metadata",
    "Product Category 1",
    "Product Category 2",
    "Variant Title",
    "Variant SKU",
    "Variant Option 1 Name",
    "Variant Option 1 Value",
    "Variant Price USD",
]

PRODUCTS = [
    {
        "handle": "maikede-b2x-kite-jacket",
        "title": "Kite Field Jacket",
        "desc": "Water-resistant sample field jacket for the Excel import check.",
        "meta": {
            "title_en": "Kite Field Jacket",
            "title_zh": "风筝野外夹克",
            "description_en": "Water-resistant sample field jacket for the Excel import check.",
            "description_zh": "防泼水野外夹克样品，用于 Excel 导入验收。",
        },
        "price": "48.50",
        "skus": {"M": "MKD-B2X-KJT-M", "L": "MKD-B2X-KJT-L"},
    },
    {
        "handle": "maikede-b2x-lantern-overshirt",
        "title": "Lantern Overshirt",
        "desc": "Brushed cotton sample overshirt for the Excel import check.",
        "meta": {
            "title_en": "Lantern Overshirt",
            "title_zh": "灯笼衬衫",
            "description_en": "Brushed cotton sample overshirt for the Excel import check.",
            "description_zh": "磨毛棉质衬衫样品，用于 Excel 导入验收。",
        },
        "price": "32.00",
        "skus": {"M": "MKD-B2X-OVS-M", "L": "MKD-B2X-OVS-L"},
    },
]

rows = []
for p in PRODUCTS:
    for size in ("M", "L"):
        rows.append(
            [
                p["handle"],
                p["title"],
                p["desc"],
                "published",
                json.dumps(p["meta"], ensure_ascii=False),
                "{{category:Workwear}}",
                "{{category:Jackets}}",
                f"{p['title']} {size}",
                p["skus"][size],
                "Size",
                size,
                p["price"],
            ]
        )

wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Products"
ws.append(HEADER)
for r in rows:
    ws.append(r)
wb.save(XLSX)

with open(CSV, "w", encoding="utf-8-sig", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(HEADER)
    w.writerows(rows)

print("xlsx:", XLSX, os.path.getsize(XLSX), "bytes")
print("csv :", CSV, os.path.getsize(CSV), "bytes (utf-8-sig / with BOM)")
print("data rows:", len(rows))

wb2 = openpyxl.load_workbook(XLSX, data_only=True)
vals = list(wb2["Products"].iter_rows(values_only=True))
print("reload header:", list(vals[0]))
print("reload data rows:", len(vals) - 1)
for r in vals[1:]:
    print("  ", r[0], "|", r[8], "| cat:", r[5], r[6], "| meta zh:", json.loads(r[4])["title_zh"])
