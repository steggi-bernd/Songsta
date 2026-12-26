/** Current bridge on Linux/ARM64 in an isolated offline container, no production data mounted. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
const target=process.argv[process.argv.indexOf('--target')+1];
assert.match(target??'',/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$/);
const run=Date.now()+'-'+randomBytes(4).toString('hex'),name='songsta-ha-qa-'+run,remote='/tmp/'+name;
assert.match(remote,/^\/tmp\/songsta-ha-qa-\d+-[a-f0-9]{8}$/);
const out=path.resolve('.test-build/qa-ha-pi',run);fs.mkdirSync(out,{recursive:true});
const files=['sync-server/server.mjs','sync-server/ha.mjs','sync-server/ha-replay.mjs','sync-server/playback.mjs','sync-server/queue-rules.mjs','sync-server/integrations.mjs','tests/ha-bridge.test.mjs','tests/ha-adversarial.test.mjs','tests/ha-activity.test.mjs','tests/ha-room-retirement.test.mjs','tests/integrations.test.mjs','tests/qa-ha-harness.mjs'];
const hash=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const report={run,target,isolated:true,productionWrites:false,sourceHashes:Object.fromEntries(files.map(f=>[f,hash(f)])),cleanup:{},startedAt:new Date().toISOString()};
const ssh=(command,input)=>execFileSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8',target,command],{input,encoding:'utf8',timeout:60000,windowsHide:true,maxBuffer:4*1024*1024});
let created=false;
try{
  report.productionBefore=JSON.parse(ssh('curl -fsS http://127.0.0.1:8196/health'));
  report.image=ssh("docker image inspect ghcr.io/steggi-bernd/songsta-sync:latest --format '{{.Id}}'").trim();assert.match(report.image,/^sha256:[a-f0-9]{64}$/);
  report.platform=ssh('uname -sm').trim();
  ssh(`mkdir -m 755 ${remote} && mkdir ${remote}/sync-server ${remote}/tests`);created=true;
  for(const file of files)ssh(`cat > ${remote}/${file}`,fs.readFileSync(file));
  const command=`docker run --rm --pull never --name ${name} --label songsta.qa=${run} --network none --read-only --tmpfs /tmp:rw,size=64m --memory 256m --cpus 0.5 --pids-limit 64 --cap-drop ALL --security-opt no-new-privileges -v ${remote}:/qa:ro -w /qa --entrypoint node ${report.image} --test --test-reporter=tap tests/ha-bridge.test.mjs tests/ha-adversarial.test.mjs tests/ha-activity.test.mjs tests/ha-room-retirement.test.mjs tests/integrations.test.mjs`;
  const output=ssh(command);fs.writeFileSync(path.join(out,'tests.tap'),output);
  report.tests=Number(/^# tests (\d+)/m.exec(output)?.[1]);report.passed=Number(/^# pass (\d+)/m.exec(output)?.[1]);report.failed=Number(/^# fail (\d+)/m.exec(output)?.[1]);
  assert.ok(report.tests>0);assert.equal(report.tests,report.passed);assert.equal(report.failed,0);
  report.productionAfter=JSON.parse(ssh('curl -fsS http://127.0.0.1:8196/health'));assert.deepEqual(report.productionAfter,report.productionBefore);
  assert.ok(files.every(f=>hash(f)===report.sourceHashes[f]));report.pass=true;
}catch(error){report.pass=false;report.error=error.message;process.exitCode=1;console.error(error.message);if(error.stdout)fs.writeFileSync(path.join(out,'tests.tap'),error.stdout);}
finally{
  try{
    ssh(`docker rm -f ${name} >/dev/null 2>&1 || true`);report.cleanup.containerRemoved=true;
    if(created){assert.match(remote,/^\/tmp\/songsta-ha-qa-\d+-[a-f0-9]{8}$/);ssh(`python3 -c 'import pathlib,re,shutil; p=pathlib.Path("${remote}").resolve(); assert p.parent==pathlib.Path("/tmp") and re.fullmatch("songsta-ha-qa-[0-9]+-[a-f0-9]{8}",p.name); shutil.rmtree(p)'`);report.cleanup.remoteFilesRemoved=true;}
  }catch(error){report.pass=false;report.cleanup.error=error.message;process.exitCode=1;}
  report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({pass:report.pass,tests:report.tests,passed:report.passed,report:path.join(out,'report.json'),cleanup:report.cleanup}));
}
