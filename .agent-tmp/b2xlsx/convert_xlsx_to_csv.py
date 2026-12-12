import csv, openpyxl, os
d = r"C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx"
src = os.path.join(d, "xlsx-fresh-products.xlsx")
dst = os.path.join(d, "xlsx-fresh-products.converted.csv")
wb = openpyxl.load_workbook(src, data_only=True)
ws = wb["Products"]
rows = list(ws.iter_rows(values_only=True))
with open(dst, "w", encoding="utf-8", newline="") as fh:
    w = csv.writer(fh)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
print("converted rows:", len(rows) - 1, "->", dst)
