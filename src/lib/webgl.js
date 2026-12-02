import { radarColor } from "./level3.js";

const VERTEX = `
attribute vec2 a_position;
void main(){ gl_Position=vec4(a_position,0.0,1.0); }
`;
const FRAGMENT = `
precision highp float;
uniform sampler2D u_data;
uniform vec2 u_resolution;
uniform vec2 u_center;
uniform vec2 u_radius;
uniform float u_bins;
uniform float u_radials;
uniform float u_first_bin;
void main(){
  vec2 uv=gl_FragCoord.xy/u_resolution;
  vec2 delta=uv-u_center;
  float radius=length(delta/u_radius);
  if(radius>1.0){ gl_FragColor=vec4(0.0); return; }
  float azimuth=atan(delta.x,delta.y);
  if(azimuth<0.0) azimuth+=6.28318530718;
  float radial=azimuth/6.28318530718*u_radials;
  float bin=radius*(u_first_bin+u_bins)-u_first_bin;
  if(bin<0.0 || bin>=u_bins){ gl_FragColor=vec4(0.0); return; }
  vec2 texCoord=vec2((bin+0.5)/u_bins,(radial+0.5)/u_radials);
  gl_FragColor=texture2D(u_data,texCoord);
}
`;

function compileShader(gl,type,source){
  const value=gl.createShader(type);
  gl.shaderSource(value,source);
  gl.compileShader(value);
  if(!gl.getShaderParameter(value,gl.COMPILE_STATUS)){
    const message=gl.getShaderInfoLog(value);
    gl.deleteShader(value);
    throw new Error(message||"WebGL shader compilation failed.");
  }
  return value;
}

function colorBytes(color){
  if(!color)return null;
  if(color.startsWith("#")){
    let hex=color.slice(1);
    if(hex.length===3)hex=[...hex].map(x=>x+x).join("");
    return [parseInt(hex.slice(0,2),16),parseInt(hex.slice(2,4),16),parseInt(hex.slice(4,6),16)];
  }
  const match=color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  return match?match.slice(1).map(Number):null;
}

export function createPolarRadarLayer(L,parsed){
  const packet=parsed?.radialPackets?.[0];
  if(!packet)throw new Error("No radial data available for WebGL rendering.");
  const lat=parsed.product.latitude,lon=parsed.product.longitude;
  if(!Number.isFinite(lat)||!Number.isFinite(lon))throw new Error("Radar coordinates are missing.");
  const rangeKm=Math.max(1,(packet.firstBin+packet.numberBins)*packet.rangeScale);
  const latSpan=rangeKm/111.32;
  const lonSpan=rangeKm/(111.32*Math.max(.15,Math.cos(lat*Math.PI/180)));
  const bins=Math.max(1,packet.numberBins),radials=Math.max(1,packet.radials.length);
  const pixels=new Uint8Array(bins*radials*4);

  // Preserve native polar gates; the shader interpolates between adjacent gates for smoother display.
  for(const radial of packet.radials){
    const angle=((radial.startAngle+Math.abs(radial.angleDelta||1)*0.5)%360+360)%360;
    const row=Math.min(radials-1,Math.floor(angle/360*radials));
    const values=radial.bins||[];
    for(let b=0;b<Math.min(bins,values.length);b++){
      const rgb=colorBytes(radarColor(parsed,values[b]));
      if(!rgb)continue;
      const offset=(row*bins+b)*4;
      pixels[offset]=rgb[0];pixels[offset+1]=rgb[1];pixels[offset+2]=rgb[2];
      pixels[offset+3]=values[b]===0?0:255;
    }
  }

  return L.Layer.extend({
    onAdd(map){
      this._map=map;
      const canvas=this._canvas=document.createElement("canvas");
      canvas.className="radar-webgl-layer";
      Object.assign(canvas.style,{position:"absolute",width:"0",height:"0",zIndex:"350",pointerEvents:"none"});
      const pane=map.getPane("radarPane")||map.createPane("radarPane");
      pane.style.zIndex="350";
      pane.style.pointerEvents="none";
      pane.appendChild(canvas);
      const gl=this._gl=canvas.getContext("webgl",{alpha:true,antialias:false,preserveDrawingBuffer:false});
      if(!gl){canvas.remove();throw new Error("WebGL is unavailable in this browser.");}

      const program=this._program=gl.createProgram();
      gl.attachShader(program,compileShader(gl,gl.VERTEX_SHADER,VERTEX));
      gl.attachShader(program,compileShader(gl,gl.FRAGMENT_SHADER,FRAGMENT));
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"WebGL program link failed.");
      gl.useProgram(program);

      const buffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      const position=gl.getAttribLocation(program,"a_position");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);

      this._texture=gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,this._texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,bins,radials,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);

      gl.uniform1i(gl.getUniformLocation(program,"u_data"),0);
      gl.uniform1f(gl.getUniformLocation(program,"u_bins"),bins);
      gl.uniform1f(gl.getUniformLocation(program,"u_radials"),radials);
      gl.uniform1f(gl.getUniformLocation(program,"u_first_bin"),packet.firstBin);
      this._update=()=>this._draw();
      map.on("move zoom resize",this._update);
      this._draw();
    },
    _draw(){
      const map=this._map,canvas=this._canvas,gl=this._gl;
      if(!map||!gl)return;
      const size=map.getSize(),dpr=Math.min(3,window.devicePixelRatio||1);
      canvas.width=Math.max(1,Math.round(size.x*dpr));
      canvas.height=Math.max(1,Math.round(size.y*dpr));
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clearColor(0,0,0,0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const topLeft=map.containerPointToLayerPoint([0,0]);
      canvas.style.left=topLeft.x+"px";
      canvas.style.top=topLeft.y+"px";
      canvas.style.width=size.x+"px";
      canvas.style.height=size.y+"px";
      const center=map.latLngToLayerPoint([lat,lon]);
      const east=map.latLngToLayerPoint([lat,lon+lonSpan]);
      const north=map.latLngToLayerPoint([lat+latSpan,lon]);
      const radiusX=Math.max(1,Math.abs(east.x-center.x));
      const radiusY=Math.max(1,Math.abs(north.y-center.y));
      const localCenter={x:center.x-topLeft.x,y:center.y-topLeft.y};
      gl.useProgram(this._program);
      gl.uniform2f(gl.getUniformLocation(this._program,"u_resolution"),canvas.width,canvas.height);
      gl.uniform2f(gl.getUniformLocation(this._program,"u_center"),localCenter.x/size.x,1-localCenter.y/size.y);
      gl.uniform2f(gl.getUniformLocation(this._program,"u_radius"),radiusX/size.x,radiusY/size.y);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    },
    onRemove(map){
      map.off("move zoom resize",this._update);
      this._canvas?.remove();
      if(this._gl&&this._texture)this._gl.deleteTexture(this._texture);
      this._gl=null;this._canvas=null;this._map=null;
    }
  })();
}
