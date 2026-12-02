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

import { readTar } from "../src/lib/archive.js";

test("TAR extraction keeps Level III messages and skips status text files",()=>{
  const enc=new TextEncoder();
  const entries=[
    ["KSGX_SDUS56_N0RNKX_200502191602",enc.encode("SDUS56 radar payload")],
    ["KSGX_NXUS66_GSMNKX_200502191607",enc.encode("NXUS66 status payload")]
  ];
  const blocks=[];
  for(const [name,data] of entries){
    const header=new Uint8Array(512);
    header.set(enc.encode(name),0);
    header.set(enc.encode(data.length.toString(8).padStart(11,"0")+"\0"),124);
    header[156]=48;header.set(enc.encode("ustar"),257);
    blocks.push(header);
    const padded=new Uint8Array(Math.ceil(data.length/512)*512);padded.set(data);blocks.push(padded);
  }
  blocks.push(new Uint8Array(1024));
  const total=blocks.reduce((n,b)=>n+b.length,0),tar=new Uint8Array(total);
  let p=0;for(const b of blocks){tar.set(b,p);p+=b.length;}
  const files=readTar(tar);
  assert.equal(files.length,1);
  assert.match(files[0].name,/N0R/);
});
