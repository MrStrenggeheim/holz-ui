import {audit} from './audit.mjs';
import {list,put} from './store.mjs';

export async function inventory(root) {
  const observation=await audit(root,{mode:'source',routes:[],includeUniform:true});
  const existing=new Map(list(root).map(r=>[r.id,r]));
  const added=[];
  for(const group of observation.groups) {
    const id='observed-'+group.id;
    if(existing.has(id)) continue;
    const usages=group.variants.flatMap(v=>v.usages);
    const files=[...new Set(usages.map(u=>u.file))];
    put(root,{id,type:'component',title:group.role,role:group.role,status:'observed',file:files[0],files:files.slice(0,8),usagesAtDiscovery:usages.length});
    added.push(id);
  }
  return {observedRoles:observation.groups.length,added};
}
