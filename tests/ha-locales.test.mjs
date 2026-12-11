import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
const flatten=(value,prefix='',out={})=>{for(const[key,row]of Object.entries(value)){const name=prefix?prefix+'.'+key:key;if(typeof row==='string')out[name]=row;else if(row&&typeof row==='object')flatten(row,name,out);}return out;};
const holes=text=>[...new Set([...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]))].sort();
test('HA English/German dictionaries cover their integration schema without empty values or broken placeholders',()=>{
  const base=flatten(JSON.parse(fs.readFileSync('custom_components/songsta/strings.json','utf8')));
  for(const language of ['en','de']){
    const dict=flatten(JSON.parse(fs.readFileSync('custom_components/songsta/translations/'+language+'.json','utf8')));
    assert.deepEqual(Object.keys(dict).sort(),Object.keys(base).sort(),language+' keys');
    for(const[key,text]of Object.entries(dict)){assert.ok(text.trim(),language+' '+key);assert.deepEqual(holes(text),holes(base[key]),language+' '+key+' placeholders');}
  }
});
