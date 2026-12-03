/** Shared bounded original-response reader for fixed read-only market adapters. */
export const MAX_NATIVE_MARKET_BODY_BYTES=200000;
export async function readNativeMarketBody(response){
  const fail=()=>{throw Error('NATIVE_MARKET_BODY_INVALID');};
  const cancel=async()=>{try{await response?.body?.cancel();}catch{/* discard remote error */}};
  if(!response?.ok||response.redirected||!response.body){await cancel();fail();}
  const encoding=response.headers?.get('content-encoding');
  if(encoding!=null&&encoding.trim().toLowerCase()!=='identity'){await cancel();fail();}
  const length=response.headers?.get('content-length');
  if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>MAX_NATIVE_MARKET_BODY_BYTES)){
    await cancel();fail();
  }
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>MAX_NATIVE_MARKET_BODY_BYTES)fail();
      chunks.push(Buffer.from(value));
    }
  }catch{try{await reader.cancel();}catch{/* discard remote error */}fail();}
  finally{reader.releaseLock();}
  return Buffer.concat(chunks,size);
}
