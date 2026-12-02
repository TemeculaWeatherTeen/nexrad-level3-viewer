import { gunzipSync, unzipSync, strFromU8 } from "fflate";

export function loadArchive(name, input) {
  const lower = name.toLowerCase();
  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (lower.endsWith(".z")) {
    bytes = uncompressUnixZ(bytes);
    return readTar(bytes);
  }
  if (lower.endsWith(".gz") || lower.endsWith(".tgz")) {
    bytes = gunzipSync(bytes);
    return lower.endsWith(".tgz") || isTar(bytes) ? readTar(bytes) : [{ name: stripExt(name), bytes }];
  }
  if (lower.endsWith(".zip")) {
    const entries = unzipSync(bytes);
    return Object.entries(entries)
      .filter(([path, data]) => isCandidate(path) && isLevel3Payload(data))
      .map(([path, data]) => ({ name: path.split("/").pop(), path, bytes: data }));
  }
  if (lower.endsWith(".tar") || isTar(bytes)) return readTar(bytes);
  return [{ name, bytes }];
}

export function readTar(bytes) {
  const files = [];
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every(v => v === 0)) break;
    const name = strFromU8(header.subarray(0, 100)).replace(/\0.*$/s, "");
    const prefix = strFromU8(header.subarray(345, 500)).replace(/\0.*$/s, "");
    const path = prefix ? `${prefix}/${name}` : name;
    const sizeText = strFromU8(header.subarray(124, 136)).replace(/\0/g, "").trim();
    const size = Number.parseInt(sizeText || "0", 8) || 0;
    const type = String.fromCharCode(header[156] || 48);
    const start = offset + 512;
    if (size < 0 || start + size > bytes.length) throw new Error(`Invalid TAR entry size for ${path || "(unnamed)"}`);
    if (name && size && (type === "0" || type === "\0") && isCandidate(path)) {
      const payload=bytes.subarray(start,start+size);
      if(isLevel3Payload(payload))files.push({ name: path.split("/").pop(), path, bytes: payload.slice() });
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function isLevel3Payload(data) { return data.length >= 4 && data[0]===0x53 && data[1]===0x44 && data[2]===0x55 && data[3]===0x53; }

function isCandidate(path) {
  return !!path && !path.endsWith("/") && !path.includes("/__MACOSX/") &&
    !path.endsWith(".DS_Store") && !path.endsWith("._") &&
    !/\.(txt|xml|json|html|pdf)$/i.test(path);
}
function isTar(bytes) { return bytes.length > 262 && strFromU8(bytes.subarray(257, 262)) === "ustar"; }
function stripExt(name) { return name.replace(/\.(gz|tgz)$/i, ""); }

// UNIX compress (.Z), LZW with the classic 8-code packing groups.
export function uncompressUnixZ(input) {
  if (input.length < 3 || input[0] !== 0x1f || input[1] !== 0x9d) {
    throw new Error("This is not a UNIX compress (.Z) stream (expected magic bytes 1F 9D).");
  }
  const flags = input[2];
  const maxBits = flags & 0x1f;
  const blockMode = (flags & 0x80) !== 0;
  if (maxBits < 9 || maxBits > 16) throw new Error(`Unsupported .Z maximum code width: ${maxBits}`);

  let pos = 3, width = 9, maxCode = (1 << width) - 1;
  let group = null, codeIndex = 0;
  const clearCode = 256, firstFree = blockMode ? 257 : 256;
  let nextCode = firstFree, oldCode = -1, finalChar = 0;
  const prefix = new Int32Array(1 << maxBits);
  const suffix = new Uint8Array(1 << maxBits);
  for (let i = 0; i < 256; i++) suffix[i] = i;

  let output = new Uint8Array(Math.max(65536, input.length * 3));
  let outLength = 0;
  const append = value => {
    if (outLength >= output.length) {
      const grown = new Uint8Array(output.length * 2);
      grown.set(output);
      output = grown;
    }
    output[outLength++] = value;
  };
  const readCode = () => {
    if (!group || codeIndex >= 8) {
      if (pos >= input.length) return -1;
      const end = Math.min(pos + width, input.length);
      group = input.subarray(pos, end);
      pos = end;
      codeIndex = 0;
    }
    const bit = codeIndex * width;
    if (bit + width > group.length * 8) return -1;
    const byte = bit >>> 3, shift = bit & 7;
    const packed = (group[byte] || 0) | ((group[byte + 1] || 0) << 8) | ((group[byte + 2] || 0) << 16);
    codeIndex++;
    return (packed >>> shift) & maxCode;
  };
  const resetGroup = () => { group = null; codeIndex = 0; };

  let code = readCode();
  if (blockMode && code === clearCode) {
    resetGroup();
    code = readCode();
  }
  if (code < 0 || code >= 256) throw new Error("Invalid first LZW code in UNIX .Z stream.");
  oldCode = code;
  finalChar = code & 255;
  append(finalChar);

  while ((code = readCode()) >= 0) {
    if (blockMode && code === clearCode) {
      width = 9; maxCode = (1 << width) - 1; nextCode = firstFree;
      resetGroup();
      code = readCode();
      if (code < 0) break;
      oldCode = code; finalChar = code & 255; append(finalChar);
      continue;
    }

    const inCode = code;
    const stack = [];
    if (code >= nextCode) {
      if (code !== nextCode) throw new Error("Corrupt .Z LZW stream: invalid dictionary reference.");
      stack.push(finalChar);
      code = oldCode;
    }
    let guard = 0;
    while (code >= 256) {
      if (code >= nextCode || guard++ > nextCode) throw new Error("Corrupt .Z LZW dictionary chain.");
      stack.push(suffix[code]);
      code = prefix[code];
    }
    finalChar = suffix[code];
    stack.push(finalChar);
    for (let i = stack.length - 1; i >= 0; i--) append(stack[i]);

    if (nextCode < (1 << maxBits)) {
      prefix[nextCode] = oldCode;
      suffix[nextCode] = finalChar;
      nextCode++;
      if (nextCode > maxCode && width < maxBits) {
        width++;
        maxCode = (1 << width) - 1;
        resetGroup();
      }
    }
    oldCode = inCode;
  }
  return output.slice(0, outLength);
}
