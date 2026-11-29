import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const event=JSON.parse(fs.readFileSync(0,'utf8'));
let root=path.resolve(event.cwd || process.cwd());
while(!fs.existsSync(path.join(root,'holz.config.json'))) {
  const parent=path.dirname(root);
  if(parent===root) process.exit(0);
  root=parent;
}
const lookup=process.argv[2]==='context';
const file=event.tool_input?.file_path;
if(!lookup && (!file || !/\.(css|scss|html?|[jt]sx?|vue|svelte|swift|kt|dart|json)$/i.test(file))) process.exit(0);
const bundled=fileURLToPath(new URL('../../../bin/holz.mjs',import.meta.url));
const installed=path.join(os.homedir(),'.local/bin/holz');
const cli=fs.existsSync(bundled)?bundled:installed;
const args=lookup?['context','--limit','4','--',event.prompt || '']:['check','--changed'];
const result=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',timeout:10000});
if(result.error) {console.error(result.error.message);process.exit(1);}
if(result.status!==0 && !lookup) {
  console.log(JSON.stringify({decision:'block',reason:(result.stdout||result.stderr).slice(0,5000)}));
} else if(lookup && result.status===0 && result.stdout.trim()!=='[]') {
  console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:result.stdout.slice(0,9000)}}));
} else if(result.status!==0){console.error(result.stderr);process.exit(1);}
