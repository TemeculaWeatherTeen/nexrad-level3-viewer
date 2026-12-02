import "./style.css";
import { unzip, gunzip, strFromU8 } from "fflate";
import nexradLevel3Data from "nexrad-level-3-data";
import { Buffer } from "buffer";

const state = { files: [], selected: 0, parsed: null };
const $ = (s) => document.querySelector(s);

document.querySelector("#app").innerHTML = `
<header class="topbar">
  <div class="brand"><div class="radar-mark">◉</div><div><b>NEXRAD <span>LEVEL III</span></b><small>HISTORICAL RADAR WORKSTATION</small></div></div>
  <div class="top-actions"><span class="status-dot"></span><span>LOCAL FILE MODE</span></div>
</header>
<main>
  <section class="intro">
    <div><p class="eyebrow">RADAR DATA EXPLORER</p><h1>Level III Viewer</h1><p class="sub">Load archived NEXRAD Level III products, inspect metadata, and explore decoded product structures.</p></div>
    <div class="station-chip"><small>EXAMPLE CASE</small><b>KNKX · 19 FEB 2005</b><span>08:00–11:00 PST</span></div>
  </section>
  <section class="upload-panel" id="dropzone">
    <div class="upload-icon">⇧</div><div><b>Drop radar files or an archive here</b><p>Individual NEXRAD Level III files, ZIP archives, or gzip files</p></div>
    <label class="primary-btn">Choose files<input id="fileInput" type="file" multiple accept=".zip,.gz,.tar,.n0r,.n0v,.n0s,.n1r,.n1v,.n2r,.n3r,*/*"></label>
    <div class="hint">Files stay in your browser. Nothing is uploaded.</div>
  </section>
  <section class="workspace">
    <aside class="sidebar">
      <div class="section-head"><b>FILE CATALOG</b><span id="fileCount">0 FILES</span></div>
      <input id="search" class="search" placeholder="Filter by station, product, time…" />
      <div id="fileList" class="file-list"><div class="empty">No files loaded yet.</div></div>
    </aside>
    <section class="detail">
      <div class="section-head"><b>PRODUCT INSPECTOR</b><span id="parseStatus">WAITING FOR DATA</span></div>
      <div id="placeholder" class="placeholder"><div class="radar-large">◉</div><h2>Load a Level III file</h2><p>Select a file to inspect its radar product, message metadata, and decoded fields.</p></div>
      <div id="result" hidden><div class="meta-grid" id="metadata"></div><div class="product-toolbar"><div><b>Decoded structure</b><small>Parser output and field inspection</small></div><button id="jsonBtn" class="secondary-btn">Copy JSON</button></div><pre id="jsonOutput" class="json-view"></pre><div class="notice"><b>Rendering status</b><p id="renderNote">This first release inspects decoded structures; geographic radar rendering is not yet implemented.</p></div></div>
    </section>
  </section>
</main>
<footer><span>NEXRAD LEVEL III VIEWER · OPEN SOURCE</span><span>Browser-side processing · No account or API key</span></footer>`;

const fileInput = $("#fileInput"), dropzone = $("#dropzone");
fileInput.addEventListener("change", e => loadFiles([...e.target.files]));
dropzone.addEventListener("dragover", e => { e.preventDefault(); dropzone.classList.add("drag"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag"));
dropzone.addEventListener("drop", e => { e.preventDefault(); dropzone.classList.remove("drag"); loadFiles([...e.dataTransfer.files]); });
$("#search").addEventListener("input", renderList);
$("#jsonBtn").addEventListener("click", async () => {
  if (!state.parsed) return;
  await navigator.clipboard.writeText(JSON.stringify(state.parsed, null, 2));
  $("#jsonBtn").textContent = "Copied";
  setTimeout(() => $("#jsonBtn").textContent = "Copy JSON", 1200);
});

async function loadFiles(files) {
  for (const file of files) {
    try {
      const name = file.name, bytes = new Uint8Array(await file.arrayBuffer());
      if (/\.zip$/i.test(name)) {
        const entries = unzip(bytes);
        for (const [entryName, data] of Object.entries(entries)) if (isRadarFile(entryName)) state.files.push(makeEntry(entryName, data));
      } else if (/\.gz$/i.test(name)) state.files.push(makeEntry(name.replace(/\.gz$/i, ""), gunzip(bytes)));
      else if (/\.tar$/i.test(name)) state.files.push(...readTar(bytes));
      else if (/\.z$/i.test(name)) throw new Error("Unix .Z compression is not supported yet. Decompress with 7-Zip, then load the .tar or extracted files.");
      else state.files.push(makeEntry(name, bytes));
    } catch (err) { alert(`Could not load ${file.name}: ${err.message}`); }
  }
  renderList();
  if (state.files.length) selectFile(0);
}
function isRadarFile(name) { return !name.endsWith("/") && !/\/__MACOSX\//.test(name) && !/\.DS_Store$/i.test(name); }
function makeEntry(name, bytes) {
  const base = name.split("/").pop();
  const match = base.match(/([A-Z]{3})_([A-Z0-9]{3})_(\d{4})_(\d{2})_(\d{2})_(\d{2})_(\d{2})_(\d{2})/i);
  return { name: base, path: name, bytes, station: match?.[1] || inferStation(base), product: match?.[2] || inferProduct(base), timestamp: match ? `${match[3]}-${match[4]}-${match[5]} ${match[6]}:${match[7]}:${match[8]} UTC` : "Not identified" };
}
function inferStation(name) { return name.match(/(?:^|_)([A-Z]{4})(?:_|$)/i)?.[1] || "Unknown"; }
function inferProduct(name) { return name.match(/(?:^|_)(N[0-9][A-Z]|[A-Z]{3})(?:_|$)/i)?.[1] || "Unknown"; }
function readTar(bytes) {
  const out = []; let offset = 0;
  while (offset + 512 <= bytes.length) {
    const h = bytes.subarray(offset, offset + 512);
    if (h.every(v => v === 0)) break;
    const name = strFromU8(h.subarray(0,100)).replace(/\0.*$/s,"");
    const size = parseInt(strFromU8(h.subarray(124,136)).replace(/\0/g,"").trim() || "0", 8) || 0;
    const start = offset + 512;
    if (name && size && start + size <= bytes.length && isRadarFile(name)) out.push(makeEntry(name, bytes.slice(start,start+size)));
    offset = start + Math.ceil(size/512)*512;
  }
  return out;
}
function renderList() {
  $("#fileCount").textContent = `${state.files.length} FILES`;
  const q = $("#search").value.toLowerCase();
  const rows = state.files.map((f,index)=>({...f,index})).filter(f => `${f.name} ${f.station} ${f.product} ${f.timestamp}`.toLowerCase().includes(q));
  $("#fileList").innerHTML = rows.length ? rows.map(f => `<button class="file-row ${f.index===state.selected?"active":""}" data-index="${f.index}"><span class="file-code">${escapeHtml(f.product)}</span><span class="file-info"><b>${escapeHtml(f.name)}</b><small>${escapeHtml(f.station)} · ${escapeHtml(f.timestamp)}</small></span></button>`).join("") : '<div class="empty">No matching files.</div>';
  document.querySelectorAll(".file-row").forEach(btn => btn.addEventListener("click",()=>selectFile(Number(btn.dataset.index))));
}
function selectFile(index) {
  state.selected = index; const entry = state.files[index]; if (!entry) return;
  renderList(); $("#placeholder").hidden = true; $("#result").hidden = false; $("#parseStatus").textContent = "DECODING…";
  $("#metadata").innerHTML = [["RADAR SITE",entry.station],["PRODUCT",entry.product],["FILE",entry.name],["SIZE",formatBytes(entry.bytes.length)],["TIMESTAMP",entry.timestamp],["SOURCE","Local file"]].map(([k,v])=>`<div class="meta-card"><small>${k}</small><b>${escapeHtml(String(v))}</b></div>`).join("");
  try {
    const decoded = nexradLevel3Data(Buffer.from(entry.bytes), { logger: false });
    state.parsed = decoded; $("#jsonOutput").textContent = JSON.stringify(decoded,null,2); $("#parseStatus").textContent = "PARSED";
    const keys = findKeys(decoded);
    $("#renderNote").textContent = keys.length ? `Decoded fields found: ${keys.slice(0,12).join(", ")}. Geographic rendering still requires product-specific radial/raster adapters and validation.` : "No recognized data arrays found. Inspect the JSON; this product may be unsupported or contain text/vector symbology.";
  } catch (err) {
    state.parsed = null; $("#jsonOutput").textContent = `Decoder error:\n${err.stack || err}`; $("#parseStatus").textContent = "DECODE ERROR"; $("#renderNote").textContent = "This file could not be decoded by the current parser.";
  }
}
function findKeys(obj,prefix="",out=[]) {
  if (!obj || typeof obj !== "object" || out.length > 100) return out;
  for (const [k,v] of Object.entries(obj)) { const p = prefix ? `${prefix}.${k}` : k; if (ArrayBuffer.isView(v)||Array.isArray(v)) out.push(p); else if (v && typeof v === "object") findKeys(v,p,out); }
  return out;
}
function formatBytes(n) { return n < 1024 ? `${n} B` : `${(n/1024).toFixed(1)} KB`; }
function escapeHtml(s) { return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
