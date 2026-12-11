import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const docker=fs.readFileSync('sync-server/Dockerfile','utf8'),workflow=fs.readFileSync('.github/workflows/sync-image.yml','utf8');
for(const[kind,files]of [
  ['container',/^COPY (.+) \.\/$/m.exec(docker)?.[1].split(/\s+/).map(f=>'sync-server/'+f)],
  ['release archive',/^\s*cp (.+) out\/songsta-sync\//m.exec(workflow)?.[1].split(/\s+/)]
])test('HA '+kind+' includes the complete import graph and can initialize the service',async t=>{
  assert.ok(files?.length);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'songsta-ha-package-'));t.after(()=>{assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});});
  for(const file of files)fs.copyFileSync(file,path.join(dir,path.basename(file)));
  const server=await import(pathToFileURL(path.join(dir,'server.mjs')).href);assert.equal(typeof server.createSyncServer,'function');
  const handler=server.createSyncHandler({dataDir:path.join(dir,'data'),jellyfinUrl:'http://127.0.0.1:9',ha:true});assert.equal(typeof handler,'function');
});

test("Home Assistant's Marketplace (and HACS) can install the integration from this repository, and a release carries it as a zip",()=>{
  const hacs=JSON.parse(fs.readFileSync('hacs.json','utf8'));assert.equal(hacs.name,'Songsta');assert.match(hacs.homeassistant,/^\d{4}\.\d{1,2}\.\d+$/);
  // The first folder below custom_components is the one it installs.
  assert.deepEqual(fs.readdirSync('custom_components',{withFileTypes:true}).filter(e=>e.isDirectory()&&e.name!=='__pycache__').map(e=>e.name),['songsta']);
  const manifest=JSON.parse(fs.readFileSync('custom_components/songsta/manifest.json','utf8'));
  for(const key of ['domain','name','version','documentation','issue_tracker','codeowners'])assert.ok(manifest[key]?.length,key);
  assert.equal(/^VERSION = "(.+)"$/m.exec(fs.readFileSync('custom_components/songsta/const.py','utf8').replaceAll('\r',''))?.[1],manifest.version);
  for(const[name,size]of [['icon.png',256],['icon@2x.png',512]]){const png=fs.readFileSync('custom_components/songsta/brand/'+name);assert.equal(png.toString('latin1',1,4),'PNG');assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[size,size],name);}
  assert.match(workflow,/zip -r songsta-home-assistant\.zip custom_components\/songsta/);assert.match(workflow,/gh release upload .*songsta-home-assistant\.zip/);
  // The app offers exactly that file.
  assert.match(fs.readFileSync('src/views/HomeAssistantView.tsx','utf8'),/releases\/latest\/download\/songsta-home-assistant\.zip/);
});
