const fs=require("fs"),path=require("path");
const root="C:\\Users\\USER\\Desktop\\MaikeDe";
const f=path.join(root,"maikede-backend","apps","backend","src","migration-scripts","catalog-sample.ts");
const b=fs.readFileSync(f);
let t=b[0]===0xff&&b[1]===0xfe?b.slice(2).toString("utf16le"):b.toString("utf8");
fs.writeFileSync(path.join(root,".agent-tmp","catalog-sample.txt"),t,"utf8");
console.log("len",t.length);