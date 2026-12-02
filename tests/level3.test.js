import test from "node:test";
import assert from "node:assert/strict";
import { parseLevel3 } from "../src/lib/level3.js";

function syntheticDigitalReflectivity() {
  const packetBytes = 14 + 2 * (6 + 3);
  const layerLength = 6 + packetBytes;
  const total = 150 + 10 + layerLength;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  const s = (o,v) => view.setInt16(o,v,false);
  const u = (o,v) => view.setUint16(o,v,false);
  const i = (o,v) => view.setInt32(o,v,false);
  const ascii = (o,str) => bytes.set(new TextEncoder().encode(str),o);

  ascii(0,"SDUS");ascii(7,"KNKX");ascii(21,"N0Q");ascii(24,"NKX");
  s(30,94);s(32,20000);i(34,43200);i(38,total-30);u(42,1);u(44,2);s(46,3);

  const pd=48;
  s(pd,-1);i(pd+2,32900);i(pd+6,-117000);s(pd+10,1000);s(pd+12,94);
  s(pd+14,2);s(pd+16,212);s(pd+18,1);s(pd+20,1);s(pd+22,20000);
  i(pd+24,43200);s(pd+28,20000);i(pd+30,43200);s(pd+34,0);s(pd+36,0);
  s(pd+38,1);s(pd+40,5);s(pd+42,-320);s(pd+44,5);s(pd+46,255);
  s(pd+74,70);s(pd+80,0);s(pd+82,0);u(pd+84,0);u(pd+86,0);
  bytes[pd+88]=1;bytes[pd+89]=0;i(pd+90,60);i(pd+94,0);i(pd+98,0);

  let p=150;
  s(p,-1);s(p+2,1);i(p+4,layerLength+8);s(p+8,1);p+=10;
  s(p,-1);i(p+2,layerLength);p+=6;
  u(p,16);p+=2;s(p,0);p+=2;s(p,3);p+=2;s(p,0);p+=2;s(p,0);p+=2;s(p,250);p+=2;s(p,2);p+=2;
  s(p,3);p+=2;s(p,0);p+=2;s(p,10);p+=2;bytes.set([0,1,10],p);p+=3;
  s(p,3);p+=2;s(p,10);p+=2;s(p,10);p+=2;bytes.set([1,2,20],p);
  return bytes;
}

test("decodes a digital reflectivity radial packet and scales bins to dBZ", () => {
  const decoded = parseLevel3(syntheticDigitalReflectivity());
  assert.equal(decoded.header.radarId,"KNKX");
  assert.equal(decoded.product.code,94);
  assert.equal(decoded.product.abbreviation,"N0Q");
  assert.equal(decoded.radialPackets.length,1);
  assert.equal(decoded.radialPackets[0].radials.length,2);
  assert.equal(decoded.radialPackets[0].radials[0].bins[0],null);
  assert.equal(decoded.radialPackets[0].radials[0].bins[1],null);
  assert.equal(decoded.radialPackets[0].radials[0].bins[2],-27);
  assert.equal(decoded.radialPackets[0].rangeScale,0.25);
});

function syntheticLegacyReflectivity() {
  const packetBytes = 14 + 8;
  const layerLength = 6 + packetBytes;
  const total = 150 + 10 + layerLength;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  const s=(o,v)=>view.setInt16(o,v,false),u=(o,v)=>view.setUint16(o,v,false),i=(o,v)=>view.setInt32(o,v,false);
  const ascii=(o,str)=>bytes.set(new TextEncoder().encode(str),o);
  ascii(0,"SDUS");ascii(7,"KNKX");ascii(21,"N0R");ascii(24,"NKX");
  s(30,19);s(32,20000);i(34,43200);i(38,total-30);u(42,1);u(44,2);s(46,3);
  const pd=48;
  s(pd,-1);i(pd+2,32900);i(pd+6,-117000);s(pd+10,1000);s(pd+12,19);
  s(pd+14,2);s(pd+16,12);s(pd+18,1);s(pd+20,1);s(pd+22,20000);
  i(pd+24,43200);s(pd+28,20000);i(pd+30,43200);s(pd+38,1);s(pd+40,5);s(pd+74,70);
  bytes[pd+88]=1;i(pd+90,60);
  let p=150;
  s(p,-1);s(p+2,1);i(p+4,layerLength+8);s(p+8,1);p+=10;
  s(p,-1);i(p+2,layerLength);p+=6;
  u(p,0xaf1f);p+=2;s(p,0);p+=2;s(p,4);p+=2;s(p,0);p+=2;s(p,0);p+=2;s(p,1000);p+=2;s(p,1);p+=2;
  s(p,1);p+=2;s(p,0);p+=2;s(p,10);p+=2;bytes.set([0x22,0x22],p);
  return bytes;
}

test("decodes legacy N0R reflectivity from AF1F run-length radial data", () => {
  const decoded=parseLevel3(syntheticLegacyReflectivity());
  assert.equal(decoded.product.code,19);
  assert.equal(decoded.product.abbreviation,"N0R");
  assert.equal(decoded.radialPackets[0].encoding,"rle4");
  assert.deepEqual(decoded.radialPackets[0].radials[0].bins,[2,2,2,2]);
  assert.ok(Math.abs(decoded.radialPackets[0].rangeScale-1)<0.01);
});

function fromBase64(value) {
  return Uint8Array.from(Buffer.from(value,"base64"));
}
const archiveFixtures={
  "N0R": "U0RVUzU2IEtTR1ggMTkxNjAyDQ0KTjBSTktYDQ0KABMyIgAA4cUAAADyAhwAAAAD//8AAICX//42zwQcABMAAgAMGMMASjIiAADhlTIiAADhtAAAAAAAAQAFgAIABQAKAA8AFAAZAB4AIwAoAC0AMgA3ADwAQQBGAEsAPAAAAAAAAEFUT64AAAAAAAAAPAAAAAAAAAAA//8AAQAAAHoAAf//AAAAcK8fAAAA5gEAARgD5wABACsMjgAK8PDwsDEgISMUEzQVNhcmFSQTFBMUExQzEiASFhcWEhAREDEyExRFFBMSExGQYRY5GxoXFmQVQxQTNBMSUyQzEjESIVAREBEiYyIREoMiExIR8BBCExI=",
  "N0V": "U0RVUzU2IEtTR1ggMTkxNjAyDQ0KTjBWTktYDQ0KABsyIgAA4dQAAAD0AhwAAAAD//8AAICX//42zwQcABsAAgAMGMgASjIiAADhlTIiAADhxgAAAAAAAQAFgAIBPAEtAR4BFAEKAQUBAQAAAgUCCgIUAh4CLQI8gAP/vwBTAAAAAAAAAAAAAAAAAAAAPAAAAAAAAAAA//8AAQAAAHwAAf//AAAAcq8fAAAA5gEAARgD5wABACwM9gAKMBo/EB8wLxsqIBoQKxAbHyAvEB8bL/AQTxofGhsv+xovayAqMHsgHDsaOxxbHDssGywrLBscixorSisYTxovEB8wLyAfIB8QLxAfSx8bTztwWhv/zxs/AA==",
  "N0S": "U0RVUzU2IEtTR1ggMTkxNjAyDQ0KTjBTTktYDQ0KADgyIgAA4dQAAAD2AhwAAAAD//8AAICX//42zwQcADgAAgAMGMwASjIiAADhlTIiAADh04AAgAAAAQAFgAIBMgEoAR4BFgEKAQUBAQAAAgUCCgIWAh4CKAIygAP/tQBJ//8d7wDyB/GAAAAAAAAAPAAAAAAAAAAA//8AAQAAAH4AAf//AAAAdK8fAAAA5gAAAAAD5wABAC0M9gAKIBcYXxA/FRYXGCAYORAaHxBPGRov8E84KR8YOSopGilKKR8ZKkkQGSggiRU6GRoZ+qopGikYKVgpJT8nTxAXPxAvIBgZLxAaGTopPxocKWAaKBknGP+/KS8Q",
  "NSP": "U0RVUzY2IEtTR1ggMTkxNjAyDQ0KTlNQTktYDQ0KABwyIgAA4dQAAADQAhwAAAAD//8AAICX//42zwQcABwAAgAMGN0ASjIiAADhlTIiAADhxgAAAAAAAQAFgAIAAAAEAAgADAAQABSAA4AAgACAAIAAgACAAIAAgAAAEwAAAAAAAAAAAAAAAAAAAAAAPAAAAAAAAAAA//8AAQAAAFgAAf//AAAATq8fAAAA8AEAARgD5wABABoM9gAKoBEiEbdQR3A3IIcVECESFDIxJ4AiFyAXERIRMiFgIUeAh0BHIRQTh/Dw8PBA9xcxEkeBZw==",
  "N0W": "U0RVUzY2IEtTR1ggMTkxNjAyDQ0KTjBXTktYDQ0KABkyIgAA4dQAAADOAhwAAAAD//8AAICX//42zwQcABkAAgAMGNwASjIiAADhlTIiAADhxgAAAAAAAQAFgAIBPAEtAR4BFAEKAQUBAQAAAgUCCgIUAh4CLQI8gAP/vwBTAAAAAAAAAAAAAAAAAAAAPAAAAAAAAAAA//8AAQAAAFYAAf//AAAATK8fAAAA8AEAARgD5wABABkM9gAKoEq/UE9wPyCPFxArGhlqL4AqHyAfOyo7YCtPgI9AT0uP8PDw8ED/HxsqG086GxorGm8=",
  "NSW": "U0RVUzY2IEtTR1ggMTkxNjAyDQ0KTlNXTktYDQ0KAB4yIgAA4dUAAAEEAhwAAAAD//8AAICX//42zwQcAB4AAgAMGN4ASjIiAADhlTIiAADhxgAAAAAAAQAFgAIAAAAEAAgADAAQABSAA4AAgACAAIAAgACAAIAAgAAAEwAAAAAAAAAAAAAAAAAAAAAAPAAAAAAAAAAA//8AAQAAAIwAAf//AAAAgq8fAAAA5gEAARgD5wABADQM9gAKMBI3EBcwJxESESASECEQERcgJxAXFCfwEEcRFyEnERIxMoEnERJBIBMRMEESISAiExEyERMREjEiMRIhEhESMRIREkESQSJBFUcRJxAXMCcgFyAXECcQFzESFxNHMXAREiEi98cSNwA=",
  "N1P": "U0RVUzM2IEtTR1ggMTkxNjAyDQ0KTjFQTktYDQ0KAE4yIgAA4jgAAACoAhwAAAAD//8AAICX//42zwQcAE4AAgAMGNgASjIiAADhlTIiAADiOAAAAAAAAAAAoAIoACACIAQgBiAIIAogDCAOIBAgEiAUIBkgHiAjICgACABkAAAyIgPEAAAAAAEAAAAAPAAAAAAAAA6D//8AAQAAADAAAf//AAAAJq8fAAAAcwEAARgH0AABAAYOBgAUQBHwkEFQ8fHxUfDA",
  "NTP": "U0RVUzU2IEtTR1ggMTkxNjAyDQ0KTlRQTktYDQ0KAFAyIgAA4jkAAADEAhwAAAAD//8AAICX//42zwQcAFAAAgAMGNkASjIiAADhlTIiAADiOAAAAAAAAAAAkAIYABACEAQQBhAIEAoQDBAOEBAQEhAUEBkQHhAoEDIBeDIgAvUyIgPEAGQAAAEAAAAAPAAAAAAAABsz//8AAQAAAEwAAf//AAAAQq8fAAAAcwEAARgH0AABABQOBgAUEzQTNGMSFCUUFTQ1FiUXJUQlFhcYKZs6GRgnFiQzcuEQUVARICHQAA=="
};

for (const [product,encoded] of Object.entries(archiveFixtures)) {
  test(`decodes an extracted real KNKX ${product} radial sample`,()=>{
    const parsed=parseLevel3(fromBase64(encoded));
    assert.equal(parsed.header.site3,"NKX");
    assert.equal(parsed.product.abbreviation,product);
    assert.equal(parsed.radialPackets.length,1);
    assert.equal(parsed.radialPackets[0].encoding,"rle4");
    assert.equal(parsed.radialPackets[0].numberRadials,1);
    assert.equal(parsed.radialPackets[0].radials.length,1);
    assert.equal(parsed.radialPackets[0].radials[0].bins.length,parsed.radialPackets[0].numberBins);
    assert.ok(Math.abs(parsed.radialPackets[0].rangeScale-(["NSP","N0W"].includes(product)?0.25:1.0))<0.001);
    if(["NSP","NSW"].includes(product))assert.equal(parsed.product.dataLevels,8);
  });
}

test("decodes a tabular Level III text block",()=>{
  const text="HAIL TEST",encoded=[];
  for(let i=0;i<text.length;i+=2)encoded.push((text.charCodeAt(i)<<8)|(text.charCodeAt(i+1)||32));
  const tabLength=8+120+6+encoded.length*2+2,total=150+tabLength;
  const bytes=new Uint8Array(total),v=new DataView(bytes.buffer);
  const s=(o,n)=>v.setInt16(o,n,false),u=(o,n)=>v.setUint32(o,n,false),i=(o,n)=>v.setInt32(o,n,false);
  const ascii=(o,str)=>bytes.set(new TextEncoder().encode(str),o);
  ascii(0,"SDUS26 KSGX 191602\r\r\nNHI NKX\r\r\n");
  s(30,59);s(32,20000);i(34,43200);i(38,total-30);s(42,1);s(44,2);s(46,2);
  s(48,-1);i(50,32900);i(54,-117000);s(58,1000);s(60,59);s(62,2);s(64,12);
  s(86,0);s(88,0);u(146,60);
  let p=150;s(p,-1);s(p+2,3);i(p+4,tabLength);p+=8+120;
  s(p,-1);p+=2;s(p,1);p+=2;s(p,80);p+=2;
  for(const word of encoded){s(p,word);p+=2;}
  s(p,-1);
  const parsed=parseLevel3(bytes);
  assert.equal(parsed.tabular.totalPages,1);
  assert.match(parsed.tabular.text,/HAIL TEST/);
});
