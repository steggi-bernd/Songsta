/** AST inventory of active UI messages; missing entries are listed, never auto-translated. */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import ts from 'typescript';
import {build} from 'esbuild';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const packs={en:'en',de:'de',es:'es',fr:'fr',it:'it',ja:'ja','pt-BR':'ptBR',ru:'ru',zh:'zh'};
// Product names, exact import filenames and technical units deliberately stay.
const invariant=new Set(['Automix','Automix: {reason}','dB','Discord','Esc','Exportify','exportify.net','FFmpeg','Genius','HI-RES','Hz','Jellyfin','Jellyfin{reach}','MP3 192 kbps','Navidrome','Navidrome{reach}','Playlist1.json','Replay','Songsta','Songsta {APP_VERSION}','Spotify','Wikipedia','YourLibrary.json','{bandLabel} Hz','+{range} dB','−{range} dB','AAC {kbps} kbps']);
const germanTerms=new Set(['Downloads','Equalizer','RADIO','Ctrl+F']);
const literals=node=>ts.isStringLiteralLike(node)?[node.text]:ts.isConditionalExpression(node)?[...literals(node.whenTrue),...literals(node.whenFalse)]:ts.isParenthesizedExpression(node)?literals(node.expression):[];
const staticOnly=node=>ts.isStringLiteralLike(node)||(ts.isConditionalExpression(node)&&staticOnly(node.whenTrue)&&staticOnly(node.whenFalse))||(ts.isParenthesizedExpression(node)&&staticOnly(node.expression));
export function messages(source,file='source.tsx'){
  const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS),direct=[],dynamic=[],raw=[];
  const at=node=>({file,line:tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1});
  function walk(node){
    if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='T'&&node.arguments[0]){
      const keys=literals(node.arguments[0]);for(const key of keys)direct.push({key,...at(node)});if(!staticOnly(node.arguments[0]))dynamic.push({...at(node),expression:node.arguments[0].getText(tree)});
    }
    if(ts.isJsxText(node)&&/[A-Za-z]{2}/.test(node.text.trim()))raw.push({...at(node),kind:'JSX',text:node.text.trim().replace(/\s+/g,' ')});
    if(ts.isJsxAttribute(node)&&['title','placeholder','accessibilityLabel','aria-label','alt','label'].includes(node.name.getText(tree))&&node.initializer&&ts.isStringLiteral(node.initializer)&&/[A-Za-z]{2}/.test(node.initializer.text))raw.push({...at(node),kind:node.name.getText(tree),text:node.initializer.text});
    ts.forEachChild(node,walk);
  }walk(tree);return{tree,direct,dynamic,raw};
}
function filesIn(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{const file=path.posix.join(dir,e.name);if(e.isDirectory())return ['locales','node_modules'].includes(e.name)?[]:filesIn(file);return /\.tsx?$/.test(file)&&!file.endsWith('.d.ts')?[file]:[];});}
const escape=value=>String(value).replaceAll('|','\\|').replace(/[\r\n]/g,' ');
export async function audit(){
  const bundle=await build({stdin:{contents:Object.entries(packs).map(([id,name])=>`export {${name} as ${id==='pt-BR'?'ptBR':id}} from './src/locales/${id}.ts';`).join('\n'),resolveDir:root,loader:'ts'},bundle:true,format:'esm',platform:'node',write:false,logLevel:'silent'});
  const exports=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const dictionaries=Object.fromEntries(Object.keys(packs).map(id=>[id,exports[id==='pt-BR'?'ptBR':id]])),files=[...filesIn('src'),...filesIn('mobile/src')],inventory=new Map(),dynamic=[],raw=[],baseKeys=new Set();
  const keep=(key,ref,kind)=>{const entry=inventory.get(key)??{key,kind,refs:[]};if(!entry.refs.some(r=>r.file===ref.file&&r.line===ref.line))entry.refs.push(ref);if(kind==='direct')entry.kind=kind;inventory.set(key,entry);};
  for(const file of files){
    const source=fs.readFileSync(path.join(root,file),'utf8'),found=messages(source,file);for(const row of found.direct)keep(row.key,row,'direct');dynamic.push(...found.dynamic);raw.push(...found.raw);
    // Labels and titles that are passed to T indirectly. They are reported as
    // candidates, separately from statically provable translation calls.
    function labels(node){if(ts.isPropertyAssignment(node)&&['label','title','message','placeholder','description','line','text'].includes(node.name.getText(found.tree).replaceAll('"','').replaceAll("'",'')))for(const key of literals(node.initializer))if(Object.hasOwn(dictionaries.de,key))keep(key,{file,line:found.tree.getLineAndCharacterOfPosition(node.getStart(found.tree)).line+1},'indirect');ts.forEachChild(node,labels);}labels(found.tree);
    try{const before=execFileSync('git',['show','v2.0.0:'+file],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true});for(const row of messages(before,file).direct)baseKeys.add(row.key);}catch{}
  }
  const holes=text=>[...new Set([...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]))].sort().join(',');
  const entries=[...inventory.values()].sort((a,b)=>a.key.localeCompare(b.key));
  for(const row of entries){row.missing=Object.keys(packs).filter(id=>id!=='en'&&!invariant.has(row.key)&&!(id==='de'&&germanTerms.has(row.key))&&(!Object.hasOwn(dictionaries[id],row.key)||!dictionaries[id][row.key].trim()));row.newSince20=row.kind==='direct'&&!baseKeys.has(row.key);}
  const placeholderErrors=[];for(const[id,pack]of Object.entries(dictionaries))for(const[key,value]of Object.entries(pack))if(holes(key)!==holes(value))placeholderErrors.push({language:id,key,value});
  const missing=entries.filter(e=>e.missing.length),result={at:new Date().toISOString(),languages:Object.keys(packs),messages:entries.length,directMessages:entries.filter(e=>e.kind==='direct').length,missing,placeholderErrors,dynamicCalls:dynamic,rawCandidates:raw,invariant:[...invariant].sort()};
  const flatten=(value,prefix='',out={})=>{for(const[key,row]of Object.entries(value)){const name=prefix?prefix+'.'+key:key;if(typeof row==='string')out[name]=row;else if(row&&typeof row==='object')flatten(row,name,out);}return out;};
  const haBase=flatten(JSON.parse(fs.readFileSync(path.join(root,'custom_components/songsta/strings.json'),'utf8')));
  const haLanguages=Object.fromEntries(['en','de'].map(id=>[id,flatten(JSON.parse(fs.readFileSync(path.join(root,`custom_components/songsta/translations/${id}.json`),'utf8')))]));
  result.haTranslations={keys:Object.keys(haBase).length,languages:Object.keys(haLanguages),missing:[],placeholderErrors:[],source:haBase};
  for(const[id,pack]of Object.entries(haLanguages))for(const[key,value]of Object.entries(haBase)){
    if(!pack[key]?.trim())result.haTranslations.missing.push({language:id,key});
    else if(holes(pack[key])!==holes(value))result.haTranslations.placeholderErrors.push({language:id,key});
  }
  fs.mkdirSync(path.join(root,'.test-build'),{recursive:true});fs.writeFileSync(path.join(root,'.test-build/qa-i18n-audit.json'),JSON.stringify(result,null,2));
  const out=['# Fehlende Übersetzungen','',`Stand: ${result.at}. Automatisch aus dem aktuellen Desktop- und Handy-Quelltext sowie allen neun Wörterbüchern ermittelt.`, '', 'Englisch ist die Quellsprache. Ein fehlender englischer Wörterbucheintrag verwendet den vorhandenen englischen Quelltext und zählt hier nicht als fehlende Übersetzung. Markennamen und absichtlich unveränderte Fachbegriffe brauchen eine redaktionelle Einordnung. Gleichlautende gültige Übersetzungen werden nicht pauschal als Fehler behandelt.','', '## Umfang','',`- ${result.directMessages} direkt nachgewiesene Texte aus T-Aufrufen, einschließlich einfacher Anführungszeichen, mehrzeiliger Aufrufe, statischer Templates und bedingter Zweige.`,`- ${entries.length-result.directMessages} zusätzliche bekannte Beschriftungskandidaten aus indirekt übersetzten Datenstrukturen.`,`- ${missing.length} unterschiedliche Schlüssel mit mindestens einem fehlenden Spracheintrag.`,`- ${placeholderErrors.length} Wörterbucheinträge mit abweichenden Platzhaltern.`,'', '| Sprache | Fehlende direkte Texte | Fehlende indirekte Kandidaten |','|---|---:|---:|'];
  for(const id of Object.keys(packs).filter(id=>id!=='en'))out.push(`| ${id==='zh'?'zh-Hans':id} | ${missing.filter(e=>e.kind==='direct'&&e.missing.includes(id)).length} | ${missing.filter(e=>e.kind==='indirect'&&e.missing.includes(id)).length} |`);
  out.push('','## Vollständige Liste fehlender Einträge','','„Neu“ bezeichnet einen direkten T-Schlüssel, der in der erfassten T-Inventur des Tags v2.0.0 noch nicht vorkam. Es ist keine Aussage darüber, wann die Funktion insgesamt eingeführt wurde. Die Zeilen verweisen auf den geprüften lokalen Stand.','','| Quelltext / Schlüssel | Fehlende Sprachen | Art / neu seit 2.0 | Fundstellen |','|---|---|---|---|');
  for(const e of missing)out.push(`| ${escape(e.key)} | ${e.missing.map(id=>id==='zh'?'zh-Hans':id).join(', ')} | ${e.kind==='direct'?'Direkt':'Indirekter Kandidat'}${e.newSince20?' · neu':''} | ${e.refs.map(r=>`${r.file}:${r.line}`).join('<br>')} |`);
  out.push('','## Texte außerhalb von T – manuell prüfen','','Dies sind Kandidaten aus sichtbaren JSX-Texten und Beschriftungsattributen. Symbole, Namen, Abkürzungen und rein technische Texte können absichtlich unverändert bleiben. Variablen aus Musiktags werden nicht übersetzt.','','| Text | Art | Fundstelle |','|---|---|---|');for(const r of raw)out.push(`| ${escape(r.text)} | ${r.kind} | ${r.file}:${r.line} |`);
  out.push('','## Absichtlich unveränderte Begriffe','',`Aus den Pflichtlücken ausgeschlossen: ${[...invariant].sort().map(k=>'`'+k+'`').join(', ')}. Deutsch verwendet außerdem etablierte Begriffe wie „Equalizer“ unverändert. „Equalizer“ bleibt für andere Sprachen als fehlender Eintrag gelistet; die Sprachredaktion kann das im Einzelfall bestätigen.`,'','## Eingebaute HA-Seite und native HA-Integration','','Die neue Seite unter Einstellungen → Erweiterungen → Home Assistant ist in der obigen App-Inventur enthalten. `custom_components/songsta` liegt inzwischen vor. Die eigene HA-Oberfläche hat getrennte Wörterbücher; ihre derzeit gelieferten Sprachen sind Englisch und Deutsch.',`Die ${result.haTranslations.keys} Einträge von strings.json sind in beiden HA-Wörterbüchern geprüft: ${result.haTranslations.missing.length} fehlende Einträge und ${result.haTranslations.placeholderErrors.length} Platzhalterabweichungen. Für es/fr/it/ja/pt-BR/ru/zh-Hans gibt es dort noch keine eigenen Sprachdateien. Die folgende Liste zeigt den Umfang einer späteren Erweiterung auf diese Sprachen; diese Einträge sind nicht in den App-Zahlen oben enthalten.`,'','| HA-Schlüssel | Englischer Text | Noch ohne eigene HA-Sprachdatei |','|---|---|---|');
  for(const[key,value]of Object.entries(haBase))out.push(`| ${escape(key)} | ${escape(value)} | es, fr, it, ja, pt-BR, ru, zh-Hans |`);
  out.push('','Backend-Protokollfehler und einige dynamische Sprach-Antworten sind eine zusätzliche Übersetzungsgrenze. MQTT und Music Assistant sind im aktuellen Quellstand konfigurierbare Adapter-Schnittstellen; eine beliebige Plugin-Installation wird dadurch nicht bereitgestellt.','','## Grenzen','','Dynamische T-Ausdrücke (z. B. T(label)) lassen sich ohne Laufzeitdaten nicht vollständig auflösen. Bekannte Titel-/Label-Werte werden als indirekte Kandidaten separat mitgeführt. Native Betriebssystemdialoge, Backend-Protokollfehler und physische Geräteabläufe werden durch diesen Audit nicht vollständig erfasst. Die maschinenlesbare Datei enthält zusätzlich alle dynamischen Aufrufe, Platzhalterbefunde und die eigene HA-Inventur.','','Reproduzieren: `node scripts/qa-i18n-audit.mjs`. Rohdaten: `.test-build/qa-i18n-audit.json`.');
  fs.writeFileSync(path.join(root,'docs/FEHLENDE-UEBERSETZUNGEN.md'),out.join('\n')+'\n');return result;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){const r=await audit();console.log(JSON.stringify({messages:r.messages,direct:r.directMessages,missingKeys:r.missing.length,placeholderErrors:r.placeholderErrors.length,rawCandidates:r.rawCandidates.length}));}
