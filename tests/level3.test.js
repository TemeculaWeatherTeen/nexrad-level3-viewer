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
