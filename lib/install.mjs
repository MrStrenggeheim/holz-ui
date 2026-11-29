import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function installAgent(root) {
  const snippet='<!-- holz-ui:start -->\nFor UI tasks run `holz context "<task>"` before editing. Follow .holz/agent.md for visual choices, review and checks.\n<!-- holz-ui:end -->';
  const dest=path.join(root,'AGENTS.md');
  const before=fs.existsSync(dest)?fs.readFileSync(dest,'utf8'):'';
  if(!before.includes('<!-- holz-ui:start -->')) fs.writeFileSync(dest,before+(before?'\n\n':'')+snippet+'\n');
  fs.copyFileSync(fileURLToPath(new URL('../integration/skills/holz-ui/SKILL.md',import.meta.url)),path.join(root,'.holz','agent.md'));
}

export function linkUserSkill(home, skill) {
  for (const base of ['.agents/skills','.claude/skills']) {
    const parent=path.join(home,base);
    const dest=path.join(parent,'holz-ui');
    fs.mkdirSync(parent,{recursive:true});
    try {fs.symlinkSync(skill,dest,'dir');}
    catch(e) {
      if(e.code!=='EEXIST') throw e;
      if(fs.realpathSync(dest)!==fs.realpathSync(skill)) throw Error('Another skill already occupies '+dest);
    }
  }
}
