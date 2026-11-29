import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {bundledGuidance} from './guidance.mjs';

const skill = new URL('../integration/skills/holz-ui/',import.meta.url);

// CLI clients can read the actual method without locating the package on disk.
export function explainMethods(hits,limit) {
  const methods=new Map(bundledGuidance().filter(r=>r.type==='method').map(r=>[r.id,r]));
  if(!hits.length && limit>0) {
    const file=fileURLToPath(new URL('SKILL.md',skill));
    const content=fs.readFileSync(file,'utf8').split('## Read by task')[0];
    return [{id:'design-method',type:'method',origin:'default',title:'Design a change someone can verify',
      file,procedure:content.split('\n').filter(line=>/^\d+\. /.test(line))}];
  }
  return hits.map(hit=>{
    const method=hit.origin==='default' && methods.get(hit.id);
    if(!method)return hit;
    return {...hit,file:fileURLToPath(new URL(method.module,skill)),
      procedure:method.content.split('\n\n').slice(2).map(paragraph=>paragraph.replaceAll('\n',' '))};
  });
}

export function formatGuidance(records) {
  if(!records.length) return 'No matching design records.';
  return records.map(r=>[
    '['+r.origin+'] '+r.title,
    r.body,
    ...(r.procedure || []),
    r.do && 'Try: '+r.do,
    r.dont && 'Avoid: '+r.dont,
    r.limit,
    r.conflictsWith?.length && 'Conflicting preferences: '+r.conflictsWith.join(', '),
    r.scope && typeof r.scope==='object' && 'Scope: '+JSON.stringify(r.scope),
    r.exceptions?.length && 'Exceptions: '+JSON.stringify(r.exceptions),
    r.source,
  ].filter(Boolean).join('\n')).join('\n\n');
}
