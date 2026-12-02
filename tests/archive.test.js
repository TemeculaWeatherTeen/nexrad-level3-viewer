import test from "node:test";
import assert from "node:assert/strict";
import { uncompressUnixZ } from "../src/lib/archive.js";

function pack9(codes) {
  const out=[];let bits=0,count=0;
  for(const code of codes){
    bits|=code<<count;count+=9;
    while(count>=8){out.push(bits&255);bits>>>=8;count-=8;}
  }
  if(count)out.push(bits&255);
  return Uint8Array.from([0x1f,0x9d,0x09,...out]);
}

test("decompresses a small UNIX compress LZW stream",()=>{
  const bytes=uncompressUnixZ(pack9([65,66,67]));
  assert.equal(new TextDecoder().decode(bytes),"ABC");
});
