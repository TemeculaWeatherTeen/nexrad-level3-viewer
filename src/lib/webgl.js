import { radarColor } from "./level3.js";

const VERTEX = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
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

void main() {
  // Pixel-center sampling; every output pixel selects one native radar gate.
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 delta = uv - u_center;
  float normalizedRange = length(delta / u_radius);
  if (normalizedRange > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float azimuth = atan(delta.x, delta.y);
  if (azimuth < 0.0) azimuth += 6.28318530718;
  float radialIndex = floor(azimuth / 6.28318530718 * u_radials);
  float binIndex = floor(normalizedRange * (u_first_bin + u_bins) - u_first_bin);

  if (binIndex < 0.0 || binIndex >= u_bins || radialIndex < 0.0 || radialIndex >= u_radials) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 texelCenter = vec2((binIndex + 0.5) / u_bins, (radialIndex + 0.5) / u_radials);
  gl_FragColor = texture2D(u_data, texelCenter);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("WebGL could not allocate a shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || "Unknown shader compilation error.";
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

function colorBytes(color) {
  if (typeof color !== "string" || !color) return null;
  if (color.startsWith("#")) {
    let hex = color.slice(1);
    if (hex.length === 3) hex = [...hex].map(value => value + value).join("");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  const match = color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  return match ? match.slice(1).map(Number) : null;
}

function angleDistance(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function buildPolarGateTexture(parsed, packet, gl) {
  const bins = Math.max(1, Number(packet.numberBins) || 0);
  const sourceRadials = (packet.radials || []).filter(radial =>
    Number.isFinite(radial.startAngle) && Number.isFinite(radial.angleDelta) && radial.angleDelta !== 0
  );
  if (!bins || !sourceRadials.length) throw new Error("The radial packet has no usable range bins or azimuths.");

  const smallestSector = Math.min(...sourceRadials.map(radial => Math.abs(radial.angleDelta)));
  const desiredRows = Math.max(360, Math.ceil(360 / Math.max(0.1, smallestSector)));
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const rows = Math.min(desiredRows, maxTextureSize);
  if (bins > maxTextureSize) throw new Error(`Radar has ${bins} range bins, exceeding this GPU's texture limit of ${maxTextureSize}.`);

  const pixels = new Uint8Array(bins * rows * 4);
  const centers = sourceRadials.map(radial => ({
    radial,
    center: ((radial.startAngle + radial.angleDelta / 2) % 360 + 360) % 360,
    halfWidth: Math.abs(radial.angleDelta) / 2
  }));

  // Resample only in azimuth. Range bins remain one-for-one and are never blended.
  for (let row = 0; row < rows; row++) {
    const azimuth = (row + 0.5) * 360 / rows;
    let selected = null;
    let bestDistance = Infinity;

    for (const candidate of centers) {
      const distance = angleDistance(azimuth, candidate.center);
      if (distance <= candidate.halfWidth + 180 / rows && distance < bestDistance) {
        selected = candidate.radial;
        bestDistance = distance;
      }
    }

    if (!selected) continue;
    const values = selected.bins || [];
    for (let bin = 0; bin < Math.min(bins, values.length); bin++) {
      const value = values[bin];
      if (value === null || value === undefined || value === 0) continue;
      const rgb = colorBytes(radarColor(parsed, value));
      if (!rgb) continue;
      const offset = (row * bins + bin) * 4;
      pixels[offset] = rgb[0];
      pixels[offset + 1] = rgb[1];
      pixels[offset + 2] = rgb[2];
      pixels[offset + 3] = 255;
    }
  }

  return { pixels, bins, rows };
}

export function createPolarRadarLayer(L, parsed) {
  const packet = parsed?.radialPackets?.[0];
  if (!packet) throw new Error("No radial data available for WebGL rendering.");
  const lat = parsed?.product?.latitude;
  const lon = parsed?.product?.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("Radar coordinates are missing.");

  const firstBin = Number(packet.firstBin) || 0;
  const rangeScale = Number(packet.rangeScale);
  if (!Number.isFinite(rangeScale) || rangeScale <= 0) throw new Error("Radar range-bin spacing is invalid.");
  const bins = Math.max(1, Number(packet.numberBins) || 0);
  const rangeKm = Math.max(1, (firstBin + bins) * rangeScale);
  const latSpan = rangeKm / 111.32;
  const lonSpan = rangeKm / (111.32 * Math.max(0.15, Math.cos(lat * Math.PI / 180)));

  const RadarLayer = L.Layer.extend({
    onAdd(map) {
      this._map = map;
      const canvas = this._canvas = document.createElement("canvas");
      canvas.className = "radar-webgl-layer";
      Object.assign(canvas.style, {
        position: "absolute", width: "0", height: "0", zIndex: "350",
        pointerEvents: "none", imageRendering: "pixelated"
      });

      const pane = map.getPane("radarPane") || map.createPane("radarPane");
      pane.style.zIndex = "350";
      pane.style.pointerEvents = "none";
      pane.appendChild(canvas);

      const gl = this._gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false
      });
      if (!gl) {
        canvas.remove();
        throw new Error("WebGL 1 is unavailable in this browser.");
      }

      const program = this._program = gl.createProgram();
      if (!program) throw new Error("WebGL could not allocate a shader program.");
      const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
      const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) || "WebGL shader program link failed.");
      }
      gl.useProgram(program);

      const buffer = gl.createBuffer();
      if (!buffer) throw new Error("WebGL could not allocate the radar vertex buffer.");
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, "a_position");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

      const { pixels, bins: textureBins, rows } = buildPolarGateTexture(parsed, packet, gl);
      const texture = this._texture = gl.createTexture();
      if (!texture) throw new Error("WebGL could not allocate the polar gate texture.");
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      // NEAREST preserves each Level III range gate as a discrete value.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, textureBins, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const textureError = gl.getError();
      if (textureError !== gl.NO_ERROR) throw new Error(`WebGL polar texture upload failed (GPU error ${textureError}).`);

      gl.uniform1i(gl.getUniformLocation(program, "u_data"), 0);
      gl.uniform1f(gl.getUniformLocation(program, "u_bins"), textureBins);
      gl.uniform1f(gl.getUniformLocation(program, "u_radials"), rows);
      gl.uniform1f(gl.getUniformLocation(program, "u_first_bin"), firstBin);
      gl.disable(gl.DITHER);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      this._draw = () => this._render();
      map.on("move zoom resize", this._draw);
      this._render();
    },

    _render() {
      const map = this._map;
      const canvas = this._canvas;
      const gl = this._gl;
      if (!map || !gl) return;

      const size = map.getSize();
      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      canvas.width = Math.max(1, Math.round(size.x * dpr));
      canvas.height = Math.max(1, Math.round(size.y * dpr));
      canvas.style.width = size.x + "px";
      canvas.style.height = size.y + "px";

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const topLeft = map.containerPointToLayerPoint([0, 0]);
      canvas.style.left = topLeft.x + "px";
      canvas.style.top = topLeft.y + "px";
      const center = map.latLngToLayerPoint([lat, lon]);
      const east = map.latLngToLayerPoint([lat, lon + lonSpan]);
      const north = map.latLngToLayerPoint([lat + latSpan, lon]);
      const radiusX = Math.max(1, Math.abs(east.x - center.x));
      const radiusY = Math.max(1, Math.abs(north.y - center.y));
      const localCenterX = center.x - topLeft.x;
      const localCenterY = center.y - topLeft.y;

      gl.useProgram(this._program);
      gl.uniform2f(gl.getUniformLocation(this._program, "u_resolution"), canvas.width, canvas.height);
      gl.uniform2f(gl.getUniformLocation(this._program, "u_center"), localCenterX / size.x, 1 - localCenterY / size.y);
      gl.uniform2f(gl.getUniformLocation(this._program, "u_radius"), radiusX / size.x, radiusY / size.y);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },

    onRemove(map) {
      map.off("move zoom resize", this._draw);
      this._canvas?.remove();
      if (this._gl && this._texture) this._gl.deleteTexture(this._texture);
      if (this._gl && this._program) this._gl.deleteProgram(this._program);
      this._gl = null;
      this._canvas = null;
      this._map = null;
    }
  });
  return new RadarLayer();
}
