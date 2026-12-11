/** A failed shared scan, used by sound-cache unit tests; native integration tests cover the decoder. */
export const unreadableSharedAnalysis = `
let hooks={};
export const configurePassageAnalysis=next=>{hooks=next};
export const cancelPassageScan=()=>{};
export async function scanPassages(){
  const tracks=globalThis.__lib?.tracks??[];let failed=0;
  for(const track of tracks){const sig=Math.floor(track.mtime)+":"+track.size;if(hooks.skip?.(track.id,sig)){failed++;continue;}
    globalThis.__asked?.push(track.path);hooks.failed?.({...track,sig});failed++;
  }
  hooks.complete?.();return{total:tracks.length,indexed:0,failed,running:false,bytes:0};
}`;
