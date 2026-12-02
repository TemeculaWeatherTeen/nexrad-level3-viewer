import bzip from "seek-bzip";

const PRODUCT_NAMES = {
  19:"Base reflectivity",20:"Long-range base reflectivity",21:"Base reflectivity",
  25:"Base velocity",26:"Base velocity",27:"Base velocity",
  28:"Base spectrum width",29:"Base spectrum width",30:"Base spectrum width",
  37:"Composite reflectivity",38:"Composite reflectivity (long range)",
  41:"Echo tops",47:"Wind product",48:"VAD wind profile",
  56:"Storm-relative mean radial velocity",57:"Vertically integrated liquid",
  58:"Storm tracking information",59:"Hail index",60:"Mesocyclone",
  61:"Tornado vortex signature",62:"Storm structure",
  65:"Low-layer composite reflectivity",66:"Mid-layer composite reflectivity",
  67:"Low-layer composite reflectivity (AP removed)",74:"Radar coded message",
  78:"One-hour precipitation accumulation",79:"Three-hour precipitation accumulation",
  80:"Storm-total precipitation accumulation",81:"Hourly digital precipitation array",
  82:"Supplemental precipitation data",90:"High-layer composite reflectivity",
  94:"Digital base reflectivity",99:"Digital base velocity",
  141:"Mesocyclone detection",153:"Super-resolution digital base reflectivity",
  154:"Super-resolution digital base velocity",155:"Super-resolution spectrum width",
  165:"Hydrometeor classification",170:"Digital one-hour accumulation",
  172:"Digital storm-total precipitation",177:"Hybrid hydrometeor classification"
};
const HCA = {
  0:"Below threshold",10:"Biological",20:"Ground clutter / AP",30:"Ice crystals",
  40:"Dry snow",50:"Wet snow",60:"Light/moderate rain",70:"Heavy rain",
  80:"Big drops",90:"Graupel",100:"Hail",110:"Large hail",120:"Giant hail",
  140:"Unknown",150:"Range folded"
};

export function parseLevel3(input) {
  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 150) throw new Error("File is too short to contain a complete NEXRAD Level III header.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const i16 = o => view.getInt16(o, false);
  const u16 = o => view.getUint16(o, false);
  const i32 = o => view.getInt32(o, false);
  const text = (a,b) => new TextDecoder("ascii").decode(bytes.subarray(a,b)).replace(/\0/g,"").trim();
  const fileType = text(0,6);
  if (!fileType.startsWith("SDUS")) throw new Error(`Not a supported NEXRAD Level III message: ${fileType || "unknown header"}`);
  const header = {
    fileType, radarId:text(7,11), ddhhmm:text(12,18), product:text(21,24), site3:text(24,27),
    messageCode:i16(30), julianDate:i16(32), messageSeconds:i32(34), messageLength:i32(38),
    source:u16(42), destination:u16(44), blockCount:i16(46)
  };
  const pd = 48;
  if (i16(pd) !== -1) throw new Error("Invalid product-description block divider.");
  const product = {
    latitude:i32(pd+2)/1000, longitude:i32(pd+6)/1000, radarHeightM:i16(pd+10),
    code:i16(pd+12), mode:i16(pd+14), vcp:i16(pd+16), sequenceNumber:i16(pd+18),
    volumeScanNumber:i16(pd+20), volumeScanDate:i16(pd+22), volumeScanSeconds:i32(pd+24),
    productDate:i16(pd+28), productSeconds:i32(pd+30), elevationNumber:i16(pd+38),
    version:bytes[pd+88], spotBlank:bytes[pd+89],
    symbologyOffset:u32(view,pd+90), graphicOffset:u32(view,pd+94), tabularOffset:u32(view,pd+98),
    abbreviation:header.product, description:PRODUCT_NAMES[i16(pd+12)] || `Product ${i16(pd+12)}`
  };

  // Product-dependent halfwords used by common legacy and digital radial products.
  if ([19,20,21].includes(product.code)) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxReflectivity=i16(pd+74);
    product.dataLevels=16;
  } else if ([25,26,27].includes(product.code)) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxNegativeVelocity=i16(pd+74);
    product.maxPositiveVelocity=i16(pd+76);
    product.dataLevels=16;
  } else if ([28,29,30].includes(product.code)) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxSpectrumWidth=i16(pd+74);
    product.dataLevels=8;
  } else if ([94,153].includes(product.code)) {
    product.elevationAngle=i16(pd+40)/10;
    product.plot={minimumDataValue:i16(pd+42)/10,dataIncrement:i16(pd+44)/10,dataLevels:i16(pd+46)};
    product.maxReflectivity=i16(pd+74);
    product.compressionMethod=i16(pd+82);
    product.uncompressedSize=u32(view,pd+84);
  } else if ([99,154].includes(product.code)) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxNegativeVelocity=i16(pd+74);
    product.maxPositiveVelocity=i16(pd+76);
    product.compressionMethod=i16(pd+82);
    product.uncompressedSize=u32(view,pd+84);
  } else if (product.code === 155) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxSpectrumWidth=i16(pd+74);
    product.compressionMethod=i16(pd+82);
    product.uncompressedSize=u32(view,pd+84);
  } else if (product.code === 165) {
    product.elevationAngle=i16(pd+40)/10;
    product.compressionMethod=i16(pd+82);
    product.uncompressedSize=u32(view,pd+84);
    product.plot={maxDataValue:150};
  } else if (product.code === 56) {
    product.elevationAngle=i16(pd+40)/10;
    product.maxNegativeVelocity=i16(pd+74);
    product.maxPositiveVelocity=i16(pd+76);
    product.averageStormSpeed=i16(pd+82)/10;
    product.averageStormDirection=i16(pd+84)/10;
  } else {
    product.elevationAngle=i16(pd+40)/10;
  }

  // Compressed Level III product payloads use BZip2 after the product-description block.
  if (product.compressionMethod > 0) {
    try {
      const decoded = bzip.decode(bytes.subarray(pd+102));
      const joined = new Uint8Array(pd+102+decoded.length);
      joined.set(bytes.subarray(0,pd+102));
      joined.set(decoded,pd+102);
      bytes = joined;
    } catch (error) {
      throw new Error(`BZip2 product decompression failed: ${error.message}`);
    }
  }

  const dataView = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const readS = o => dataView.getInt16(o,false);
  const readU = o => dataView.getUint16(o,false);
  const readI = o => dataView.getInt32(o,false);
  const symOffset = 30 + product.symbologyOffset*2;
  const result = { header, product, radialPackets:[], graphic:null, tabular:null, warnings:[] };

  if (product.symbologyOffset > 0 && symOffset+10 <= bytes.length) {
    let p=symOffset;
    const divider=readS(p), blockId=readS(p+2), blockLength=readI(p+4), layers=readS(p+8);
    p+=10;
    if (divider!==-1) throw new Error(`Invalid symbology divider: ${divider}`);
    if (blockId!==1) {
      result.warnings.push(`Symbology block ID ${blockId} is text/undocumented; retained as metadata only.`);
    } else {
      for(let layer=0;layer<layers && p+6<=bytes.length;layer++){
        const layerStart=p, layerDivider=readS(p), layerLength=readI(p+2);
        p+=6;
        if(layerDivider!==-1 || layerLength<6 || layerStart+layerLength>bytes.length){
          result.warnings.push(`Layer ${layer+1} has an invalid length or divider.`); break;
        }
        const layerEnd=layerStart+layerLength;
        while(p+2<=layerEnd){
          const packetCode=readU(p);
          if(packetCode===16){
            const packet=parseDigitalRadial(dataView,p,product);
            result.radialPackets.push(packet); p=packet.endOffset;
          }else if(packetCode===0xaf1f){
            const packet=parseRleRadial(dataView,p,product);
            result.radialPackets.push(packet); p=packet.endOffset;
          }else{
            result.warnings.push(`Packet 0x${packetCode.toString(16).padStart(4,"0")} is not decoded by this viewer yet.`);
            break;
          }
        }
        p=layerEnd;
      }
    }
  } else if (product.symbologyOffset > 0) {
    result.warnings.push("Symbology offset points outside the file.");
  }
  if (product.tabularOffset > 0) {
    try { result.tabular = parseTabular(dataView, 30 + product.tabularOffset * 2); }
    catch (error) { result.warnings.push(`Tabular block could not be decoded: ${error.message}`); }
  }
  if (product.graphicOffset > 0) result.warnings.push("A graphic block is present; vector/symbol packet rendering is not implemented yet.");
  if (!result.radialPackets.length && !result.tabular) result.warnings.push("No supported radial or tabular data block was found. This product may use a vector, raster, or legacy packet not yet supported.");
  return result;
}

function u32(view,o){return view.getUint32(o,false);}
function parseDigitalRadial(view,offset,product){
  let p=offset;
  const code=view.getUint16(p,false);p+=2;
  const firstBin=view.getInt16(p,false);p+=2;
  const numberBins=view.getInt16(p,false);p+=2;
  const iSweepCenter=view.getInt16(p,false);p+=2;
  const jSweepCenter=view.getInt16(p,false);p+=2;
  const rangeScale=view.getInt16(p,false)/1000;p+=2;
  const numberRadials=view.getInt16(p,false);p+=2;
  const radials=[];
  for(let r=0;r<numberRadials && p+6<=view.byteLength;r++){
    const bytesInRadial=view.getInt16(p,false);p+=2;
    const startAngle=view.getInt16(p,false)/10;p+=2;
    const angleDelta=view.getInt16(p,false)/10;p+=2;
    if(bytesInRadial<0 || p+bytesInRadial>view.byteLength) throw new Error("Radial packet overruns the message.");
    const raw=new Uint8Array(numberBins);
    const count=Math.min(numberBins,bytesInRadial);
    for(let i=0;i<count;i++) raw[i]=view.getUint8(p+i);
    p+=bytesInRadial;
    const bins=Array.from(raw,value=>{
      if([94,153].includes(product.code)){
        if(value<=1)return null;
        return product.plot.minimumDataValue + value*product.plot.dataIncrement;
      }
      if([99,154].includes(product.code)){
        if(value<=1)return null;
        return (value-129)*0.5;
      }
      if(product.code===165)return value;
      return value;
    });
    radials.push({startAngle,angleDelta,bins,raw});
  }
  return {packetCode:code,firstBin,numberBins,iSweepCenter,jSweepCenter,rangeScale,numberRadials,radials,endOffset:p,encoding:"digital"};
}
function parseRleRadial(view,offset,product){
  let p=offset;
  const code=view.getUint16(p,false);p+=2;
  const firstBin=view.getInt16(p,false);p+=2;
  const numberBins=view.getInt16(p,false);p+=2;
  const iSweepCenter=view.getInt16(p,false);p+=2;
  const jSweepCenter=view.getInt16(p,false);p+=2;
  const packetScale=view.getInt16(p,false)/1000;p+=2;
  const numberRadials=view.getInt16(p,false);p+=2;
  // AF1F scale is a display-pixel factor, not physical range. Legacy product bin spacing is product-defined.
  const rangeScale=({19:1.0,20:2.0,25:0.25,26:0.5,27:1.0,28:0.25,29:0.5,30:1.0,56:1.0,78:1.0,79:1.0,80:1.0})[product.code] || 1.0;
  const radials=[];
  for(let r=0;r<numberRadials && p+6<=view.byteLength;r++){
    const rleLength=view.getInt16(p,false)*2;p+=2;
    const startAngle=view.getInt16(p,false)/10;p+=2;
    const angleDelta=view.getInt16(p,false)/10;p+=2;
    if(rleLength<0 || p+rleLength>view.byteLength) throw new Error("RLE radial packet overruns the message.");
    const bins=[];
    for(let i=0;i<rleLength;i++){
      const value=view.getUint8(p+i),run=value>>4,level=value&15;
      for(let n=0;n<run;n++)bins.push(level);
    }
    p+=rleLength;
    radials.push({startAngle,angleDelta,bins:bins.slice(0,numberBins),raw:bins.slice(0,numberBins)});
  }
  return {packetCode:code,firstBin,numberBins,iSweepCenter,jSweepCenter,rangeScale,packetScale,numberRadials,radials,endOffset:p,encoding:"rle4"};
}

function parseTabular(view,offset){
  const s=o=>view.getInt16(o,false),u=o=>view.getUint16(o,false),i=o=>view.getInt32(o,false);
  let p=offset;
  if(p+8>view.byteLength)throw new Error("Truncated tabular block header.");
  const divider=s(p),blockId=s(p+2),blockLength=i(p+4);p+=8;
  if(divider!==-1||blockId!==3)throw new Error(`Unexpected tabular block header (${divider}, ${blockId}).`);
  if(blockLength<1||offset+blockLength>view.byteLength)throw new Error("Tabular block length exceeds message.");
  p+=18+102;
  if(p+6>view.byteLength||s(p)!==-1)throw new Error("Missing tabular text divider.");
  p+=2;
  const totalPages=u(p);p+=2;
  const charactersPerLine=u(p);p+=2;
  const pages=[];
  for(let page=0;page<totalPages&&p+2<=view.byteLength;page++){
    const lines=[];let line="";
    while(p+2<=view.byteLength){
      const word=s(p);p+=2;
      if(word===-1)break;
      if(word!==0x0050){
        line+=String.fromCharCode((word>>8)&255)+String.fromCharCode(word&255);
        while(charactersPerLine>0&&line.length>=charactersPerLine){lines.push(line.slice(0,charactersPerLine));line=line.slice(charactersPerLine);}
      }
    }
    if(line.trim())lines.push(line);
    pages.push(lines);
  }
  return {blockId,totalPages,charactersPerLine,pages,text:pages.map(lines=>lines.join("\n")).join("\n\n")};
}

export function flattenRadials(parsed){
  return parsed?.radialPackets?.flatMap(packet=>packet.radials||[])||[];
}
export function productLabel(parsed){
  return parsed?.product?.description || parsed?.header?.product || "Unknown product";
}
export function valueLabel(parsed){
  const code=parsed?.product?.code;
  if([19,20,21].includes(code))return "Base reflectivity (16-level image categories; dBZ ranges)";
  if([25,26,27].includes(code))return "Base radial velocity (16-level categories)";
  if([28,30].includes(code))return "Spectrum width (8-level image categories)";
  if([94,153].includes(code))return "Reflectivity (dBZ)";
  if([78,79,80].includes(code))return "Rainfall accumulation (16-level categories; see product text for thresholds)";
  if([99,154].includes(code))return "Radial velocity (m/s)";
  if(code===165)return "Hydrometeor class";
  if(code===56)return "Storm-relative velocity (16-level categories)";
  return parsed?.header?.product || "Encoded Level III value";
}
export function decodeDisplayValue(parsed,raw){
  const code=parsed?.product?.code;
  if(raw===null || raw===undefined)return null;
  if(code===165)return HCA[raw] || `Class ${raw}`;
  if([19,20,21].includes(code)){
    const precip=["ND","5–10 dBZ","10–15 dBZ","15–20 dBZ","20–25 dBZ","25–30 dBZ","30–35 dBZ","35–40 dBZ","40–45 dBZ","45–50 dBZ","50–55 dBZ","55–60 dBZ","60–65 dBZ","65–70 dBZ","70–75 dBZ","75+ dBZ"];
    const clear=["ND","−28 to −24 dBZ","−24 to −20 dBZ","−20 to −16 dBZ","−16 to −12 dBZ","−12 to −8 dBZ","−8 to −4 dBZ","−4 to 0 dBZ","0 to 4 dBZ","4 to 8 dBZ","8 to 12 dBZ","12 to 16 dBZ","16 to 20 dBZ","20 to 24 dBZ","24 to 28 dBZ","28+ dBZ"];
    return (parsed.product.mode===1?clear:precip)[raw] || `Level ${raw}`;
  }
  if(code===56)return raw===0?"No data":raw===15?"Range folded":`Storm-relative velocity category ${raw} (16-level)`;
  if([25,26,27].includes(code))return raw===0?"No data":raw===15?"Range folded":`Velocity category ${raw} (16-level)`;
  if([28,30].includes(code))return raw===0?"No data":`Spectrum-width category ${raw} (8-level)`;
  if([78,79,80].includes(code))return raw===0?"No data":`Rainfall accumulation category ${raw}`;
  if([99,154].includes(code))return `${Number(raw).toFixed(1)} m/s`;
  return raw;
}
// GR2Analyst 3 default base-reflectivity table, based on Gibson Ridge's
// published ColorTables_300.pdf. The intervals are 10 dBZ wide.
// Keep this lookup identical to the 14 color stops in .reflectivity-bar
// so the map gates and the visible legend use the same color ramp.
const GR2_BR_COLORS = [
  [164,164,255],[100,100,192],[64,128,255],[32,64,128],
  [0,255,0],[0,128,0],[255,255,0],[255,128,0],
  [255,0,0],[160,0,0],[255,0,255],[128,0,128],
  [255,255,255],[128,128,128]
];
function gr2ReflectivityColor(dbz){
  if(!Number.isFinite(dbz)||dbz<10)return null;
  const position=Math.max(0,Math.min(GR2_BR_COLORS.length-1,(dbz-10)/70*(GR2_BR_COLORS.length-1)));
  const index=Math.min(GR2_BR_COLORS.length-2,Math.floor(position));
  const fraction=position-index;
  const rgb=GR2_BR_COLORS[index].map((channel,i)=>
    Math.round(channel+(GR2_BR_COLORS[index+1][i]-channel)*fraction)
  );
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}
export function radarColor(parsed,value){
  if(value===null || value===undefined)return null;
  const code=parsed?.product?.code;
  if([19,20,21].includes(code)){
    // Legacy precipitation-mode categories represent successive 5 dBZ bins.
    // Clear-air mode uses the separate negative-to-positive category scale.
    const dbz=parsed.product.mode===1
      ? -26+(Math.max(1,Math.min(15,Math.round(value)))-1)*4
      : 7.5+(Math.max(1,Math.min(15,Math.round(value)))-1)*5;
    return gr2ReflectivityColor(dbz);
  }
  if([94,153].includes(code))return gr2ReflectivityColor(Number(value));
  if(code===165){
    const colors={0:"#000000",10:"#00a64a",20:"#8b6b42",30:"#a7e5ff",40:"#d4f0ff",50:"#f0ffff",60:"#00d9ed",70:"#0072ff",80:"#a800d9",90:"#a6d600",100:"#f2dc00",110:"#ff9700",120:"#e51c23",140:"#b0b0b0",150:"#ffffff"};
    return colors[value] || "#c7c7c7";
  }
  if([25,26,27,56].includes(code)){
    const colors=["#000000","#00e0ff","#0080ff","#320096","#00fb90","#00bb99","#008f00","#cdc99f","#767676","#f88700","#ffcf00","#ffff00","#ae0000","#d07000","#ff0000","#77007d"];
    return colors[Math.max(0,Math.min(15,Math.round(value)))];
  }
  if([28,30].includes(code)){
    const colors=["#000000","#767676","#9c9c9c","#00bb00","#ff0000","#d07000","#ffff00","#77007d"];
    return colors[Math.max(0,Math.min(7,Math.round(value)))];
  }
  if([78,79,80].includes(code)){
    const colors=["#000000","#b9e7ff","#65c8ff","#2585df","#22a65a","#8cc63e","#e5d52a","#f4a126","#ed6a24","#d93625","#a61c45","#bb4acb","#8136ad","#5145a8","#d9d9d9","#ffffff"];
    return colors[Math.max(0,Math.min(15,Math.round(value)))];
  }
  if([99,154].includes(code)){
    const v=Math.max(-63.5,Math.min(63,Number(value))),t=(v+63.5)/126.5;
    const a=t<.5?[0,224,255]:[255,207,0],b=t<.5?[0,143,0]:[255,0,0],u=t<.5?t*2:(t-.5)*2;
    const rgb=a.map((x,i)=>Math.round(x+(b[i]-x)*u));
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  }
  const palette=["#172554","#1d4ed8","#06b6d4","#22c55e","#eab308","#f97316","#dc2626","#a855f7"];
  return palette[Math.max(0,Math.min(7,Math.floor(Number(value)||0)))];
}

export function drawPpi(canvas,parsed,options={}){
  const size=options.size||900,ctx=canvas.getContext("2d");
  canvas.width=size;canvas.height=size;
  ctx.clearRect(0,0,size,size);
  const packets=parsed?.radialPackets||[];
  if(!packets.length)return {rangeKm:0,radials:0};
  const packet=packets[0],cx=size/2,cy=size/2,padding=8;
  const rangeKm=Math.max(1,(packet.firstBin+packet.numberBins)*packet.rangeScale);
  const radius=size/2-padding,pxPerKm=radius/rangeKm;
  ctx.save();
  ctx.translate(0,0);
  for(const radial of packet.radials){
    const bins=radial.bins||[];
    const a0=(radial.startAngle-90)*Math.PI/180;
    const delta=(Math.abs(radial.angleDelta)||1)*Math.PI/180;
    for(let i=0;i<bins.length;i++){
      const color=radarColor(parsed,bins[i]);
      if(!color)continue;
      const r0=Math.max(0,(packet.firstBin+i)*packet.rangeScale*pxPerKm);
      const r1=(packet.firstBin+i+1)*packet.rangeScale*pxPerKm;
      const a1=a0+delta;
      ctx.beginPath();ctx.moveTo(cx+Math.cos(a0)*r0,cy+Math.sin(a0)*r0);
      ctx.lineTo(cx+Math.cos(a0)*r1,cy+Math.sin(a0)*r1);
      ctx.arc(cx,cy,r1,a0,a1,false);
      ctx.lineTo(cx+Math.cos(a1)*r0,cy+Math.sin(a1)*r0);
      if(r0>0)ctx.arc(cx,cy,r0,a1,a0,true);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
    }
  }
  ctx.restore();
  return {rangeKm,radials:packet.radials.length};
}

export function formatProductTimestamp(parsed){
  const p=parsed?.product;
  if(!p)return null;
  const day=Number(p.productDate);
  const seconds=Number(p.productSeconds);
  if(!Number.isFinite(day)||!Number.isFinite(seconds)||day<=0)return null;
  const date=new Date(Date.UTC(1970,0,1)+(day-1)*86400000+seconds*1000);
  return Number.isNaN(date.getTime())?null:date.toISOString();
}
