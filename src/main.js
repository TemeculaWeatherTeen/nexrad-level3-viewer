import "./style.css";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { loadArchive } from "./lib/archive.js";
import { parseLevel3, drawPpi, productLabel, valueLabel, radarColor } from "./lib/level3.js";
import { createPolarRadarLayer } from "./lib/webgl.js";

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY || "";

const $ = id => document.getElementById(id);
const state = { files:[], currentId:null, filtered:[], timer:null, map:null, radarLayer:null, siteMarker:null, rings:null, geoLayers:[], quadIds:[], initialRadarViewSet:false };
const PRODUCT_LABELS = {
  19:"N0R/N1R/N2R/N3R · Base reflectivity",
  20:"N0Z · Long-range base reflectivity",
  25:"N0W · Base velocity",
  27:"N0V/N1V/N2V/N3V · Base velocity",
  28:"NSP · Base spectrum width",
  30:"NSW · Base spectrum width",
  37:"NCR · Composite reflectivity",
  38:"NCZ · Composite reflectivity (long range)",
  41:"NET · Echo tops",
  47:"NWP · Wind product",
  48:"NVW · VAD wind profile",
  56:"N0S/N1S/N2S/N3S · Storm-relative velocity",
  57:"NVL · Vertically integrated liquid",
  58:"NST · Storm tracking",
  59:"NHI · Hail index",
  60:"NME · Mesocyclone",
  61:"NTV · Tornado vortex signature",
  62:"NSS · Storm structure",
  65:"NLL · Low-layer composite reflectivity",
  66:"NML · Mid-layer composite reflectivity",
  67:"NLA · Low-layer composite reflectivity (AP removed)",
  74:"RCM · Radar coded message",
  78:"N1P · One-hour precipitation accumulation",
  79:"N3P · Three-hour precipitation accumulation",
  80:"NTP · Storm-total precipitation accumulation",
  81:"DPA · Hourly digital precipitation array",
  82:"SPD · Supplemental precipitation data",
  90:"NHL · High-layer composite reflectivity",
  94:"N0Q/NXQ · Digital base reflectivity",
  99:"N0U/NXU · Digital base velocity",
  141:"NMD · Mesocyclone detection",
  153:"Super-resolution reflectivity",
  154:"Super-resolution velocity",
  155:"Super-resolution spectrum width",
  165:"N0H · Hydrometeor classification",
  170:"DAA · Digital one-hour accumulation",
  172:"DTA · Digital storm-total precipitation",
  177:"HHC · Hybrid hydrometeor classification"
};

document.querySelector("#app").innerHTML = `
<header class="topbar">
  <div class="brand"><div class="radar-mark">◉</div><div><b>NEXRAD <span>LEVEL III</span></b><small>HISTORICAL RADAR WORKSTATION</small></div></div>
  <div class="top-actions"><span class="status-dot"></span><span>LOCAL PROCESSING · NO UPLOAD</span></div>
</header>
<main>
  <section class="intro">
    <div><h1>Level III Viewer</h1><p class="sub">Load NEXRAD Level III radar files or a ZIP archive. Files are processed locally in your browser.</p></div>
  </section>
  <section class="upload-panel">
    <input id="fileInput" type="file" multiple accept=".zip,.gz,.tgz,.tar,.z,.Z,.n0r,.n0v,.n0q,.n0s,.n0h,*/*">
    <label for="geoInput">GeoJSON overlay:</label>
    <input id="geoInput" type="file" accept=".geojson,.json,application/geo+json,application/json" multiple>
    <button class="secondary-btn" id="clearBtn">Clear</button>
  </section>
  <div class="load-status" id="loadStatus" aria-live="polite">Ready for radar data.</div>
  <section class="controls">
    <div class="control-group"><label for="productSelect">PRODUCT</label><select id="productSelect"><option value="all">All products</option></select></div>
    <div class="control-group"><label for="tiltSelect">ELEVATION</label><select id="tiltSelect"><option value="all">All tilts</option></select></div>
    <div class="control-group"><label for="viewSelect">DISPLAY</label><select id="viewSelect"><option value="map">Geographic map</option><option value="quad">Four-panel comparison</option></select></div>
    <div class="control-group toggles"><label>MAP OVERLAYS</label><div><label class="check"><input id="ringsToggle" type="checkbox" checked> Range rings</label><label class="check"><input id="siteToggle" type="checkbox" checked> Radar site</label></div></div>
  </section>
  <section class="workspace">
    <aside class="sidebar">
      <div class="section-head"><b>FILE CATALOG</b><span id="fileCount">0 FILES</span></div>
      <input id="search" class="search" placeholder="Filter station, product, time…" />
      <div id="fileList" class="file-list"><div class="empty">No files loaded yet.</div></div>
    </aside>
    <section class="detail">
      <div class="section-head"><b>RADAR DISPLAY</b><span id="parseStatus">WAITING FOR DATA</span></div>
      <div class="radar-stage" id="mapStage"><div id="map"></div><div id="mapMessage" class="map-message">Load a Level III radar file to begin.</div></div>
      <div id="quadStage" class="quad-stage" hidden>
        <div class="quad-cell"><div class="quad-head"><select id="quad0"></select><span id="quadLabel0"></span></div><canvas id="quadCanvas0"></canvas></div>
        <div class="quad-cell"><div class="quad-head"><select id="quad1"></select><span id="quadLabel1"></span></div><canvas id="quadCanvas1"></canvas></div>
        <div class="quad-cell"><div class="quad-head"><select id="quad2"></select><span id="quadLabel2"></span></div><canvas id="quadCanvas2"></canvas></div>
        <div class="quad-cell"><div class="quad-head"><select id="quad3"></select><span id="quadLabel3"></span></div><canvas id="quadCanvas3"></canvas></div>
      </div>
      <div class="legend-row"><div id="legend" class="legend"><b>RADAR LEGEND</b><span>Load a supported radial product.</span></div><div id="rangeInfo" class="range-info"></div></div>
      <div class="timeline">
        <div class="timeline-top"><b>SCAN TIMELINE</b><span id="timeLabel">—</span></div>
        <div class="timeline-controls"><button id="prevBtn" class="icon-btn" title="Previous scan">◀</button><button id="playBtn" class="play-btn">▶ Play</button><button id="nextBtn" class="icon-btn" title="Next scan">▶</button><input id="timeline" type="range" min="0" max="0" value="0" disabled><span id="frameCount">0 / 0</span></div>
      </div>
      <div class="meta-grid" id="metadata"><div class="meta-card"><small>RADAR SITE</small><b>—</b></div><div class="meta-card"><small>PRODUCT</small><b>—</b></div><div class="meta-card"><small>SCAN TIME</small><b>—</b></div><div class="meta-card"><small>ELEVATION</small><b>—</b></div><div class="meta-card"><small>VCP</small><b>—</b></div><div class="meta-card"><small>FILE SIZE</small><b>—</b></div></div>
      <div class="data-toolbar"><div><b>Message inspection</b><small>Decoded header, product metadata, packet summary and warnings</small></div><div><button id="jsonBtn" class="secondary-btn" disabled>Download JSON</button><button id="pngBtn" class="secondary-btn" disabled>Export PNG</button></div></div>
      <pre id="inspection" class="inspection">No product selected.</pre>
    </section>
  </section>
</main>
<footer><span>NEXRAD LEVEL III VIEWER · OPEN SOURCE</span><span>Local browser processing · NOAA Level III format</span></footer>`;

const fileInput=$("fileInput");
$("geoInput").addEventListener("change",e=>loadGeoJSON([...e.target.files]));
fileInput.addEventListener("change",e=>addFiles([...e.target.files]));
$("clearBtn").addEventListener("click",clearFiles);
$("search").addEventListener("input",renderList);
$("productSelect").addEventListener("change",refreshFilters);
$("tiltSelect").addEventListener("change",refreshFilters);
$("viewSelect").addEventListener("change",toggleView);
$("ringsToggle").addEventListener("change",updateOverlays);
$("siteToggle").addEventListener("change",updateOverlays);
$("timeline").addEventListener("input",e=>selectFiltered(Number(e.target.value)));
$("prevBtn").addEventListener("click",()=>step(-1));
$("nextBtn").addEventListener("click",()=>step(1));
$("playBtn").addEventListener("click",togglePlayback);
$("jsonBtn").addEventListener("click",downloadJson);
$("pngBtn").addEventListener("click",downloadPng);
for(let i=0;i<4;i++) $("quad"+i).addEventListener("change",()=>renderQuadCell(i));

initMap();

async function addFiles(files){
  if(!files.length)return;
  stopPlayback();
  let loaded=0, skipped=0;
  for(const file of files){
    setStatus(`Reading ${file.name}…`);
    try{
      if(file.size>1024*1024*1024)throw new Error("File exceeds the 1 GB safety limit.");
      const extracted=loadArchive(file.name,new Uint8Array(await file.arrayBuffer()));
      if(!extracted.length){skipped++;continue;}
      for(const entry of extracted){
        const meta=quickMeta(entry.bytes,entry.name);
        state.files.push({id:crypto.randomUUID(),name:entry.name,path:entry.path||entry.name,bytes:entry.bytes,meta,parsed:null,parseError:null});
        loaded++;
      }
    }catch(error){skipped++;console.error(error);setStatus(`${file.name}: ${error.message}`);}
    await yieldToUI();
  }
  state.files.sort((a,b)=>(a.meta.timestamp||"").localeCompare(b.meta.timestamp||""));
  populateProducts();
  renderList();
  if(state.files.length){$("productSelect").value=state.files.at(-1).meta.product||"all";refreshFilters(true);}
  setStatus(`Loaded ${loaded.toLocaleString()} file(s)${skipped?`; ${skipped} file(s) skipped or failed`:""}. Select a product and scan.`);
}
async function loadGeoJSON(files){
  for(const file of files){
    try{
      const data=JSON.parse(await file.text());
      if(!data||!["FeatureCollection","Feature","Polygon","MultiPolygon","LineString","MultiLineString","Point","MultiPoint"].includes(data.type))throw new Error("File is not valid GeoJSON.");
      const layer=L.geoJSON(data,{
        style:feature=>{
          const props=feature?.properties||{},color=validColor(props.stroke||props.color||props.fill)||"#f4c15d";
          return {color,weight:2,opacity:.9,fillColor:validColor(props.fill)||color,fillOpacity:.16};
        },
        pointToLayer:(feature,latlng)=>L.circleMarker(latlng,{radius:5,color:"#fff",weight:1,fillColor:validColor(feature?.properties?.markerColor)||"#f4c15d",fillOpacity:1}),
        onEachFeature:(feature,featureLayer)=>{
          const props=feature?.properties||{},popup=document.createElement("pre");
          popup.className="geo-popup";popup.textContent=Object.entries(props).slice(0,30).map(([k,v])=>`${k}: ${typeof v==="object"?JSON.stringify(v):v}`).join(String.fromCharCode(10))||file.name;
          featureLayer.bindPopup(popup);
        }
      }).addTo(state.map);
      state.geoLayers.push(layer);
      if(layer.getBounds?.().isValid?.())state.map.fitBounds(layer.getBounds(),{padding:[24,24],maxZoom:10});
      setStatus(`Added GeoJSON overlay: ${file.name}`);
    }catch(error){setStatus(`Could not load GeoJSON ${file.name}: ${error.message}`);}
  }
}
function validColor(value){return typeof value==="string"&&/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value)?value:null;}
function quickMeta(bytes,name){
  const meta={name,station:"Unknown",product:"Unknown",code:null,elevation:null,timestamp:filenameTime(name),lat:null,lon:null,vcp:null};
  if(bytes.length>=150){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const ascii=new TextDecoder("ascii");
    if(ascii.decode(bytes.subarray(0,4))==="SDUS"){
      meta.station="K"+ascii.decode(bytes.subarray(24,27)).trim();
      meta.product=ascii.decode(bytes.subarray(21,24)).trim();
      meta.code=v.getInt16(60,false);
      meta.lat=v.getInt32(50,false)/1000;meta.lon=v.getInt32(54,false)/1000;
      meta.vcp=v.getInt16(64,false);
      meta.elevationNumber=v.getInt16(86,false);
      if(!meta.timestamp){
        const day=v.getInt16(76,false),seconds=v.getInt32(78,false);
        if(day>0&&seconds>=0)meta.timestamp=new Date(Date.UTC(1970,0,1)+(day-1)*86400000+seconds*1000).toISOString();
      }
    }
  }
  return meta;
}
function filenameTime(name){
  const m=name.match(/(?:^|\/)(?:[A-Z]{3,4}_)?[A-Z0-9]{3}_?(\d{4})[_-]?(\d{2})[_-]?(\d{2})[_-]?(\d{2})[_-]?(\d{2})[_-]?(\d{2})/i);
  if(!m)return null;
  return new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6])).toISOString();
}
function populateProducts(){
  const products=[...new Set(state.files.map(f=>f.meta.product).filter(p=>p&&p!=="Unknown"))].sort();
  $("productSelect").innerHTML='<option value="all">All products</option>'+products.map(p=>`<option value="${escapeAttr(p)}">${escapeHtml(p)} · ${escapeHtml(PRODUCT_LABELS[state.files.find(f=>f.meta.product===p)?.meta.code]||p)}</option>`).join("");
}
function refreshFilters(keepSelection=false){
  const product=$("productSelect").value;
  const candidates=state.files.filter(f=>product==="all"||f.meta.product===product);
  const tilts=[...new Set(candidates.map(f=>f.meta.elevationNumber).filter(v=>v!==null&&v!==undefined))].sort((a,b)=>a-b);
  const currentTilt=$("tiltSelect").value;
  $("tiltSelect").innerHTML='<option value="all">All tilts</option>'+tilts.map(v=>`<option value="${v}">Cut ${v}</option>`).join("");
  if(tilts.some(v=>String(v)===currentTilt))$("tiltSelect").value=currentTilt;
  const tilt=$("tiltSelect").value;
  state.filtered=candidates.filter(f=>tilt==="all"||String(f.meta.elevationNumber)===tilt);
  if(!state.filtered.length){renderList();return;}
  const current=state.files.find(f=>f.id===state.currentId);
  let next=keepSelection&&current?state.filtered.find(f=>f.id===current.id):null;
  if(!next)next=state.filtered.at(-1);
  $("timeline").max=Math.max(0,state.filtered.length-1);
  $("timeline").disabled=state.filtered.length<2;
  selectFile(next.id);
}
function renderList(){
  const q=$("search").value.toLowerCase();
  const list=state.files.filter(f=>`${f.name} ${f.meta.station} ${f.meta.product} ${f.meta.timestamp||""}`.toLowerCase().includes(q));
  $("fileCount").textContent=`${state.files.length.toLocaleString()} FILES`;
  $("fileList").innerHTML=list.length?list.map(f=>`<button class="file-row ${f.id===state.currentId?"active":""}" data-id="${f.id}"><span class="file-code">${escapeHtml(f.meta.product)}</span><span class="file-info"><b>${escapeHtml(f.name)}</b><small>${escapeHtml(f.meta.station)} · ${escapeHtml(formatTime(f.meta.timestamp))}</small></span></button>`).join(""):'<div class="empty">No matching files.</div>';
  $("fileList").querySelectorAll(".file-row").forEach(btn=>btn.addEventListener("click",()=>{
    const file=state.files.find(f=>f.id===btn.dataset.id);
    if(file){
      const productChanged=file.meta.product&&$("productSelect").value!==file.meta.product;
      const tiltChanged=file.meta.elevationNumber!=null&&$("tiltSelect").value!==String(file.meta.elevationNumber);
      if(productChanged||tiltChanged){
        $("productSelect").value=file.meta.product||"all";
        $("tiltSelect").value=file.meta.elevationNumber!=null?String(file.meta.elevationNumber):"all";
        refreshFilters(true);
      }
    }
    selectFile(btn.dataset.id);
  }));
}
function selectFiltered(index){const file=state.filtered[index];if(file)selectFile(file.id);}
function selectFile(id,keepPlayback=false){
  if(!keepPlayback)stopPlayback();
  const file=state.files.find(f=>f.id===id);if(!file)return;
  state.currentId=id;
  const timelineIndex=state.filtered.findIndex(f=>f.id===id);
  if(timelineIndex>=0)$("timeline").value=timelineIndex;
  $("frameCount").textContent=`${Math.max(0,timelineIndex+1)} / ${state.filtered.length}`;
  $("timeLabel").textContent=formatTime(file.meta.timestamp);
  renderList();
  if(!file.parsed&&!file.parseError){
    $("parseStatus").textContent="DECODING…";setStatus(`Decoding ${file.name}…`);
    try{file.parsed=parseLevel3(file.bytes);file.meta.station=file.parsed.product.abbreviation?file.meta.station:file.meta.station;file.meta.code=file.parsed.product.code;}
    catch(error){file.parseError=error.message;}
  }
  if(file.parseError){
    $("parseStatus").textContent="DECODE ERROR";$("mapMessage").textContent=file.parseError;
    if(state.radarLayer){state.map.removeLayer(state.radarLayer);state.radarLayer=null;}
    if(state.siteMarker){state.map.removeLayer(state.siteMarker);state.siteMarker=null;}
    if(state.rings)state.rings.clearLayers();
    $("rangeInfo").textContent="";
    $("inspection").textContent=file.parseError;$("jsonBtn").disabled=true;$("pngBtn").disabled=true;
    updateMetadata(file,null);return;
  }
  const parsed=file.parsed;
  $("parseStatus").textContent=parsed.radialPackets.length?"RADIAL DATA DECODED":"MESSAGE DECODED";
  $("mapMessage").textContent=parsed.radialPackets.length?"":"This product contains no supported radial packet. See message inspection for details.";
  updateMetadata(file,parsed);renderMap(parsed);renderLegend(parsed);
  $("inspection").textContent=JSON.stringify(summarize(parsed),null,2);
  $("jsonBtn").disabled=false;$("pngBtn").disabled=!parsed.radialPackets.length;
  setStatus(`Decoded ${file.name} · ${parsed.radialPackets.length} radial packet(s)`);
  if($("viewSelect").value==="quad"){populateQuadOptions();syncQuadToTime();}
}
function updateMetadata(file,parsed){
  const p=parsed?.product||{};
  const rows=[
    ["RADAR SITE",parsed?.header?.site3?`K${parsed.header.site3}`:file.meta.station],
    ["PRODUCT",p.abbreviation||file.meta.product],
    ["SCAN TIME",formatTime(file.meta.timestamp)],
    ["ELEVATION",p.elevationAngle!==undefined?`${p.elevationAngle.toFixed(1)}°`:file.meta.elevationNumber!=null?`Tilt ${file.meta.elevationNumber}`:"—"],
    ["VCP",p.vcp??file.meta.vcp??"—"],
    ["FILE SIZE",formatBytes(file.bytes.length)]
  ];
  $("metadata").innerHTML=rows.map(([k,v])=>`<div class="meta-card"><small>${k}</small><b>${escapeHtml(String(v??"—"))}</b></div>`).join("");
}
function renderMap(parsed){
  if(!state.map)return;
  if(state.radarLayer){state.map.removeLayer(state.radarLayer);state.radarLayer=null;}
  const p=parsed.product,packet=parsed.radialPackets[0];
  if(!packet){$("rangeInfo").textContent="";$("parseStatus").textContent="NO RADIAL DATA";updateOverlays();return;}
  const rangeKm=Math.max(1,(packet.firstBin+packet.numberBins)*packet.rangeScale);
  const lat=p.latitude,lon=p.longitude;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)){
    $("rangeInfo").textContent="Radar coordinates missing";
    $("parseStatus").textContent="INVALID RADAR LOCATION";
    return;
  }
  try{
    state.radarLayer=createPolarRadarLayer(L,parsed).addTo(state.map);
    if(!state.initialRadarViewSet){
      state.map.setView([lat,lon],Math.max(5,Math.min(9,Math.floor(9-Math.log2(Math.max(1,rangeKm/120))))));
      state.initialRadarViewSet=true;
    }
    updateOverlays();
    $("rangeInfo").textContent=`Max range ${rangeKm.toFixed(1)} km · ${packet.radials.length} radials · WEBGL POLAR TEXTURE`;
    $("parseStatus").textContent="WEBGL ACTIVE";
    setStatus("Radar rendered directly from polar bins using WebGL. No PNG fallback is used.");
  }catch(error){
    console.error("WebGL radar renderer failed:",error);
    const message=error?.message||String(error);
    const stack=error?.stack||"No JavaScript stack trace was provided.";
    $("rangeInfo").textContent="WebGL error: "+message;
    $("mapMessage").textContent="WebGL error: "+message+"\\n"+stack;
    $("parseStatus").textContent="WEBGL ERROR";
    setStatus("WebGL rendering failed: "+message);
  }
}

function initMap(){
  state.map=L.map("map",{zoomControl:true,preferCanvas:true}).setView([32.9,-117.0],7);
  // MapTiler Cloud's Leaflet raster endpoint omits the /512/ path segment.
  // Leaflet still displays native 512px tiles using tileSize + zoomOffset.
  const tileUrl=`https://api.maptiler.com/maps/streets-v4-dark/{z}/{x}/{y}.png?key=${encodeURIComponent(MAPTILER_KEY)}`;
  const tiles=L.tileLayer(tileUrl,{minZoom:1,maxZoom:20,tileSize:512,zoomOffset:-1,crossOrigin:true,attribution:'© <a href="https://www.maptiler.com/copyright/">MapTiler</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
  let loadedTiles=0;
  tiles.on("tileload",()=>{loadedTiles++;if(loadedTiles===1)setStatus("Basemap loaded successfully.");});
  tiles.on("tileerror",event=>{
    const src=event?.tile?.src||"unknown tile URL";
    console.error("MapTiler tile failed:",src,event);
    setStatus("Basemap tile failed to load. Check the browser's network access to api.maptiler.com.");
  });
  tiles.addTo(state.map);
  if(!MAPTILER_KEY)setStatus("MapTiler key not configured. Add the VITE_MAPTILER_KEY GitHub Actions secret to load the dark basemap.");
  state.rings=L.layerGroup().addTo(state.map);
}

function updateOverlays(){
  if(!state.map)return;
  if(state.rings)state.rings.clearLayers();
  const file=state.files.find(f=>f.id===state.currentId),p=file?.parsed?.product;
  if(!p)return;
  if($("siteToggle").checked){
    if(state.siteMarker)state.map.removeLayer(state.siteMarker);
    state.siteMarker=L.circleMarker([p.latitude,p.longitude],{radius:5,color:"#ffffff",weight:2,fillColor:"#22a8e0",fillOpacity:1}).bindTooltip(`${file.meta.station} radar`).addTo(state.map);
  }else if(state.siteMarker){state.map.removeLayer(state.siteMarker);state.siteMarker=null;}
  if($("ringsToggle").checked&&state.rings){
    const max=(file.parsed.radialPackets[0]?.firstBin+file.parsed.radialPackets[0]?.numberBins)*file.parsed.radialPackets[0]?.rangeScale;
    for(let km=50;km<=max;km+=50)L.circle([p.latitude,p.longitude],{radius:km*1000,color:"#d9e5ef",weight:1,opacity:.35,fill:false,dashArray:"4 6"}).addTo(state.rings).bindTooltip(`${km} km`);
  }
}
function renderLegend(parsed){
  const code=parsed.product.code;
  if([19,20,21].includes(code)){
    $("legend").innerHTML='<b>BASE REFLECTIVITY · 16 LEVELS</b><span class="reflectivity-bar"></span><span>Legacy reflectivity categories; use the original product specification for exact thresholds</span>';
  }else if([25,26,27,56].includes(code)){
    $("legend").innerHTML='<b>RADIAL VELOCITY · 16 LEVELS</b><span class="velocity-bar"></span><span>Cool colors = toward radar · Warm colors = away · category values</span>';
  }else if([28,30].includes(code)){
    $("legend").innerHTML='<b>SPECTRUM WIDTH · 8 LEVELS</b><span class="spectrum-bar"></span><span>Velocity dispersion categories</span>';
  }else if([78,79,80].includes(code)){
    $("legend").innerHTML='<b>PRECIPITATION ACCUMULATION · 16 LEVELS</b><span class="precip-bar"></span><span>Category colors; inspect tabular block for product parameters</span>';
  }else if([99,154].includes(code)){
    $("legend").innerHTML='<b>DIGITAL RADIAL VELOCITY · m/s</b><span class="velocity-bar"></span><span>Negative = toward radar · Positive = away</span>';
  }else if(code===165){
    $("legend").innerHTML='<b>HYDROMETEOR CLASS</b><span class="legend-chip" style="--c:#00a64a">Biological</span><span class="legend-chip" style="--c:#8b6b42">Clutter/AP</span><span class="legend-chip" style="--c:#a7e5ff">Ice</span><span class="legend-chip" style="--c:#00d9ed">Rain</span><span class="legend-chip" style="--c:#f2dc00">Graupel</span><span class="legend-chip" style="--c:#e51c23">Hail</span>';
  }else if([94,153].includes(code)){
    $("legend").innerHTML='<b>REFLECTIVITY · dBZ</b><span class="reflectivity-bar"></span><span>Actual digital reflectivity values</span>';
  }else{
    $("legend").innerHTML=`<b>${escapeHtml(valueLabel(parsed).toUpperCase())}</b><span>Product-specific encoding; see message details.</span>`;
  }
}
function toggleView(){
  const quad=$("viewSelect").value==="quad";
  $("mapStage").hidden=quad;$("quadStage").hidden=!quad;
  if(quad)populateQuadOptions();
  else setTimeout(()=>state.map?.invalidateSize(),100);
}
function populateQuadOptions(){
  const options=state.files.map(f=>({id:f.id,label:`${f.meta.station} · ${f.meta.product} · ${formatTime(f.meta.timestamp)}`}));
  const current=state.files.find(f=>f.id===state.currentId);
  for(let i=0;i<4;i++){
    const el=$("quad"+i);
    el.innerHTML=options.map(o=>`<option value="${o.id}">${escapeHtml(o.label)}</option>`).join("");
    let id=state.quadIds[i];
    if(!options.some(o=>o.id===id)){
      const used=state.quadIds.slice(0,i).map(q=>state.files.find(f=>f.id===q)?.meta.product);
      const pool=state.files.filter(f=>f.meta.product&&!used.includes(f.meta.product));
      pool.sort((x,y)=>Math.abs(new Date(x.meta.timestamp||0)-new Date(current?.meta.timestamp||0))-Math.abs(new Date(y.meta.timestamp||0)-new Date(current?.meta.timestamp||0)));
      id=pool[0]?.id||state.files[Math.min(i,state.files.length-1)]?.id||state.currentId;
    }
    if(id)el.value=id;
    state.quadIds[i]=el.value;
    renderQuadCell(i);
  }
}
function syncQuadToTime(){
  const current=state.files.find(f=>f.id===state.currentId);
  if(!current?.meta.timestamp)return;
  const target=Date.parse(current.meta.timestamp);
  for(let i=0;i<4;i++){
    const chosen=state.files.find(f=>f.id===state.quadIds[i]);
    if(!chosen)continue;
    const candidates=state.files.filter(f=>f.meta.product===chosen.meta.product&&f.meta.station===chosen.meta.station&&f.meta.timestamp);
    if(!candidates.length)continue;
    candidates.sort((a,b)=>Math.abs(Date.parse(a.meta.timestamp)-target)-Math.abs(Date.parse(b.meta.timestamp)-target));
    $("quad"+i).value=candidates[0].id;
    state.quadIds[i]=candidates[0].id;
    renderQuadCell(i);
  }
}
function renderQuadCell(i){
  const id=$("quad"+i).value,file=state.files.find(f=>f.id===id);if(!file)return;
  if(!file.parsed&&!file.parseError){try{file.parsed=parseLevel3(file.bytes);}catch(e){file.parseError=e.message;}}
  const canvas=$("quadCanvas"+i),ctx=canvas.getContext("2d");
  if(file.parsed?.radialPackets.length){drawPpi(canvas,file.parsed,{size:520});$("quadLabel"+i).textContent=`${file.meta.station} · ${file.meta.product}`;}
  else{canvas.width=520;canvas.height=520;ctx.fillStyle="#8fa5ba";ctx.fillRect(0,0,520,520);ctx.fillStyle="#15263a";ctx.font="14px sans-serif";ctx.fillText(file.parseError||"No radial packet",25,260);$("quadLabel"+i).textContent=file.meta.product;}
  state.quadIds[i]=id;
}
function step(direction,keepPlayback=false){
  if(!state.filtered.length)return;
  const i=state.filtered.findIndex(f=>f.id===state.currentId);
  const next=(i+direction+state.filtered.length)%state.filtered.length;
  selectFile(state.filtered[next].id,keepPlayback);
}
function togglePlayback(){
  if(state.timer){stopPlayback();return;}
  if(state.filtered.length<2)return;
  $("playBtn").textContent="Ⅱ Pause";
  state.timer=setInterval(()=>step(1,true),650);
}
function stopPlayback(){if(state.timer){clearInterval(state.timer);state.timer=null;}$("playBtn").textContent="▶ Play";}
function clearFiles(){
  stopPlayback();state.files=[];state.filtered=[];state.currentId=null;
  $("fileList").innerHTML='<div class="empty">No files loaded yet.</div>';$("fileCount").textContent="0 FILES";
  $("productSelect").innerHTML='<option value="all">All products</option>';$("tiltSelect").innerHTML='<option value="all">All tilts</option>';
  $("timeline").value=0;$("timeline").max=0;$("timeline").disabled=true;$("frameCount").textContent="0 / 0";
  $("metadata").innerHTML="";$("inspection").textContent="No product selected.";$("parseStatus").textContent="WAITING FOR DATA";
  $("legend").innerHTML="<b>RADAR LEGEND</b><span>Load a supported radial product.</span>";$("rangeInfo").textContent="";
  if(state.radarLayer){state.map.removeLayer(state.radarLayer);state.radarLayer=null;}
  if(state.siteMarker){state.map.removeLayer(state.siteMarker);state.siteMarker=null;}
  if(state.rings)state.rings.clearLayers();
  state.geoLayers.forEach(layer=>state.map.removeLayer(layer));state.geoLayers=[];
  $("mapMessage").textContent="Load a Level III radar file to begin.";$("jsonBtn").disabled=true;$("pngBtn").disabled=true;
  setStatus("File catalog cleared.");
}
function summarize(parsed){
  return {header:parsed.header,product:parsed.product,tabular:parsed.tabular||null,warnings:parsed.warnings,radialPackets:parsed.radialPackets.map(p=>({packetCode:`0x${p.packetCode.toString(16)}`,encoding:p.encoding,firstBin:p.firstBin,numberBins:p.numberBins,rangeScaleKm:p.rangeScale,numberRadials:p.numberRadials,radials:p.radials.length,exampleRadial:p.radials[0]?{startAngle:p.radials[0].startAngle,angleDelta:p.radials[0].angleDelta,firstValues:p.radials[0].bins.slice(0,24)}:null})),};
}
function exportDecoded(parsed){
  return {
    header:parsed.header,product:parsed.product,tabular:parsed.tabular,warnings:parsed.warnings,
    radialPackets:parsed.radialPackets.map(packet=>({
      packetCode:packet.packetCode,encoding:packet.encoding,firstBin:packet.firstBin,numberBins:packet.numberBins,
      iSweepCenter:packet.iSweepCenter,jSweepCenter:packet.jSweepCenter,rangeScaleKm:packet.rangeScale,
      packetScale:packet.packetScale,numberRadials:packet.numberRadials,
      radials:packet.radials.map(radial=>({startAngle:radial.startAngle,angleDelta:radial.angleDelta,bins:Array.from(radial.bins),raw:Array.from(radial.raw)}))
    }))
  };
}
function downloadJson(){
  const file=state.files.find(f=>f.id===state.currentId);if(!file?.parsed)return;
  const blob=new Blob([JSON.stringify(exportDecoded(file.parsed),null,2)],{type:"application/json"});
  downloadBlob(blob,`${safeName(file.name)}.json`);
}
function downloadPng(){
  const file=state.files.find(f=>f.id===state.currentId);if(!file?.parsed?.radialPackets.length)return;
  const canvas=document.createElement("canvas");drawPpi(canvas,file.parsed,{size:1800});
  canvas.toBlob(blob=>{if(blob)downloadBlob(blob,`${safeName(file.name)}-ppi.png`);});
}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
function safeName(name){return name.replace(/[^a-z0-9_-]+/gi,"_").replace(/^_+|_+$/g,"");}
function setStatus(message){$("loadStatus").textContent=message;}
function formatTime(value){if(!value)return"Time unavailable";const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toISOString().replace("T"," ").replace(".000Z"," UTC");}
function formatBytes(n){return n<1024?`${n} B`:`${(n/1024).toFixed(1)} KB`;}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function escapeAttr(s){return escapeHtml(s);}
function yieldToUI(){return new Promise(resolve=>setTimeout(resolve,0));}
