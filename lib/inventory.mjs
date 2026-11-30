import {audit} from './audit.mjs';

export async function inventory(root) {
  const observation=await audit(root,{mode:'source',routes:[],includeUniform:true});
  const components=observation.groups.map(group=>{
    const usages=group.variants.flatMap(v=>v.usages);
    const files=[...new Set(usages.map(u=>u.file))];
    return {id:'observed-'+group.id,type:'component',title:group.role,role:group.role,status:'observed',
      file:files[0],files:files.slice(0,8),usagesAtDiscovery:usages.length};
  });
  return {observedRoles:components.length,components};
}
