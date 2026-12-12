const fs=require("fs"),path=require("path");
const root="C:\\Users\\USER\\Desktop\\MaikeDe";
function walk(dir,rel){
  let out=[];
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    if(["node_modules",".next",".git","dist",".turbo","playwright-report","test-results"].includes(e.name))continue;
    const r=rel?rel+"/"+e.name:e.name;
    if(e.isDirectory())out=out.concat(walk(path.join(dir,e.name),r));
    else out.push(r);
  }
  return out;
}
const out=walk(path.join(root,"maikede-e2e"),"");
fs.writeFileSync(path.join(root,".agent-tmp","e2e-tree.txt"),out.join("\n"),"utf8");
console.log(out.length+" files");