/** Isolated real Home Assistant tests on the Pi; never mounts production configuration. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
const arg=name=>process.argv[process.argv.indexOf(name)+1];
const phase=arg('--phase'),target=arg('--target');
assert.ok(['prepare','test','cleanup'].includes(phase));
assert.match(target??'',/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$/);
const stateFile=path.resolve('.test-build/qa-smarthome-ha-session.json');
const state=phase==='prepare'?{run:Date.now()+'-'+randomBytes(4).toString('hex'),target}:JSON.parse(fs.readFileSync(stateFile,'utf8'));
assert.equal(state.target,target);
assert.match(state.run,/^\d+-[a-f0-9]{8}$/);
const name='songsta-smarthome-qa-'+state.run,remote='/tmp/'+name,out=path.resolve('.test-build/qa-smarthome-ha',state.run);
assert.match(remote,/^\/tmp\/songsta-smarthome-qa-\d+-[a-f0-9]{8}$/);
fs.mkdirSync(out,{recursive:true});
const sshArgs=['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8'];
const quote=s=>"'"+String(s).replaceAll("'","'\\''")+"'";
const ssh=(command,input)=>execFileSync('ssh',[...sshArgs,target,command],{input,encoding:'utf8',timeout:60000,windowsHide:true,maxBuffer:4*1024*1024});
async function run(command,logFile){
  const child=spawn('ssh',[...sshArgs,target,command],{windowsHide:true,stdio:['ignore','pipe','pipe']});const log=fs.createWriteStream(logFile);
  for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{log.write(data);process.stdout.write(data);});
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});await new Promise(r=>log.end(r));assert.equal(code,0,'Remote test command failed; see '+logFile);
}
const image=tag=>{const id=ssh('docker image inspect '+quote(tag)+" --format '{{.Id}}'").trim();assert.match(id,/^sha256:[a-f0-9]{64}$/);return id;};
const persist=()=>fs.writeFileSync(stateFile,JSON.stringify(state,null,2));
function upload(){
  const archive=path.join(out,'sources.tar');
  execFileSync('tar',['--exclude=__pycache__','--exclude=*.pyc','-cf',archive,'custom_components/songsta','tests/ha_integration','sync-server'],{windowsHide:true});
  execFileSync('scp',[...sshArgs,archive,target+':'+remote+'/sources.tar'],{windowsHide:true,timeout:60000});
  ssh('mkdir -p '+remote+'/src && tar -xf '+remote+'/sources.tar -C '+remote+'/src');
  const hashes={};for(const dir of ['custom_components/songsta','tests/ha_integration','sync-server']){
    function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const file=path.posix.join(d,e.name);if(e.isDirectory()){if(e.name!=='__pycache__')walk(file);}else if(/\.(py|mjs|json|yaml|ini)$/.test(file))hashes[file]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');}}walk(dir);
  }return hashes;
}
try{
  if(phase==='prepare'){
    state.haImage=image('ghcr.io/home-assistant/home-assistant:stable');state.nodeImage=image('ghcr.io/steggi-bernd/songsta-sync:latest');
    state.uid=ssh('id -u').trim();state.gid=ssh('id -g').trim();assert.match(state.uid,/^\d+$/);assert.match(state.gid,/^\d+$/);persist();
    ssh('mkdir -m 755 '+remote+' && mkdir '+remote+'/bin '+remote+'/results');
    ssh(`docker run --rm --pull never --network none --user ${state.uid}:${state.gid} --cap-drop ALL --security-opt no-new-privileges -v ${remote}/bin:/out --entrypoint cp ${state.nodeImage} /usr/local/bin/node /out/node`);
    // Keep the image's HA runtime and native dependencies. Install the matching
    // test plugin without resolving/reinstalling the whole HA distribution.
    const install='uv pip install --python /work/venv/bin/python --default-index https://pypi.org/simple --index-strategy unsafe-best-match ';
    const testDeps='coverage==7.15.4 freezegun==1.5.5 license-expression==30.4.3 mock-open==1.4.0 PyGithub==2.9.1 pipdeptree==2.26.1 pytest-asyncio==1.4.0 pytest-aiohttp==1.1.1 pytest-cov==7.1.0 pytest-freezer==0.4.9 pytest-github-actions-annotate-failures==0.4.2 pytest-socket==0.8.0 pytest-timeout==2.4.0 pytest-unordered==0.8.0 pytest-picked==0.5.1 pytest-xdist==3.8.0 pytest==9.0.3 requests==2.34.2 requests-mock==1.12.1 respx==0.23.1 syrupy==6.0.0 tqdm==4.67.1 unidiff==1.0.0';
    const setup='uv venv --system-site-packages /work/venv && '+install+'--no-deps pytest-homeassistant-custom-component==0.13.364 && '+install+testDeps+' && /work/bin/node --version && /work/venv/bin/python -c '+quote('import importlib.metadata as m; print(m.version("homeassistant")); print(m.version("pytest-homeassistant-custom-component"))');
    await run(`docker run --rm --pull never --name ${name} --user ${state.uid}:${state.gid} --read-only --tmpfs /tmp:rw,size=256m --memory 1536m --cpus 1 --pids-limit 128 --cap-drop ALL --security-opt no-new-privileges -e UV_CACHE_DIR=/work/cache -v ${remote}:/work --entrypoint sh ${state.haImage} -c ${quote(setup)}`,path.join(out,'prepare.log'));
    state.prepared=true;persist();console.log(JSON.stringify({prepared:true,run:state.run,out}));
  }else if(phase==='test'){
    assert.ok(state.prepared);const hashes=upload();const stamp=Date.now();
    const pytest='/work/venv/bin/python -m pytest -p no:cacheprovider --timeout=45 --junitxml=/results/pytest-'+stamp+'.xml tests/ha_integration -q';
    try{
      await run(`docker run --rm --pull never --name ${name} --network none --user ${state.uid}:${state.gid} --read-only --tmpfs /tmp:rw,size=256m --memory 1536m --cpus 1 --pids-limit 128 --cap-drop ALL --security-opt no-new-privileges -e PYTHONDONTWRITEBYTECODE=1 -e PATH=/work/bin:/work/venv/bin:/usr/local/bin:/usr/bin:/bin -v ${remote}:/work:ro -v ${remote}/results:/results -w /work/src --entrypoint sh ${state.haImage} -c ${quote(pytest)}`,path.join(out,'test-'+stamp+'.log'));
      for(const[f,h]of Object.entries(hashes))assert.equal(createHash('sha256').update(fs.readFileSync(f)).digest('hex'),h,'Source changed during HA tests: '+f);
      state.lastTest={at:new Date().toISOString(),pass:true,sourceHashes:hashes,log:'test-'+stamp+'.log'};
    }catch(error){state.lastTest={at:new Date().toISOString(),pass:false,sourceHashes:hashes,log:'test-'+stamp+'.log',error:error.message};throw error;}
    finally{execFileSync('scp',[...sshArgs,target+':'+remote+'/results/pytest-'+stamp+'.xml',path.join(out,'pytest-'+stamp+'.xml')],{windowsHide:true,timeout:30000});persist();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(state,null,2));}
  }else{
    ssh('docker rm -f '+name+' >/dev/null 2>&1 || true');
    ssh('python3 -c '+quote(`import pathlib,re,shutil; p=pathlib.Path("${remote}").resolve(); assert p.parent==pathlib.Path("/tmp") and re.fullmatch("songsta-smarthome-qa-[0-9]+-[a-f0-9]{8}",p.name); shutil.rmtree(p)`));
    state.cleanup={containerRemoved:true,remoteFilesRemoved:true,at:new Date().toISOString()};persist();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(state,null,2));console.log(JSON.stringify(state.cleanup));
  }
}catch(error){console.error(error.message);process.exitCode=1;}
