// Dump repo files as UTF-8 text into one output file.
const fs = require("fs");
const path = require("path");
const root = "C:\\Users\\USER\\Desktop\\MaikeDe";
const listFile = path.join(root, ".agent-tmp", "filelist.txt");
const outFile = path.join(process.argv[2] || path.join(root, ".agent-tmp", "dump.txt"));
const names = fs.readFileSync(listFile, "utf8").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
let out = "";
for (const n of names) {
  const p = path.join(root, n);
  out += "\n\n===== FILE: " + n + "\n";
  try {
    const buf = fs.readFileSync(p);
    let txt;
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) txt = buf.slice(2).toString("utf16le");
    else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) txt = buf.slice(3).toString("utf8");
    else txt = buf.toString("utf8");
    out += txt;
  } catch (e) {
    out += "(error: " + e.message + ")";
  }
}
fs.writeFileSync(outFile, out, "utf8");
console.log("wrote " + outFile + " chars=" + out.length);