const RL = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12,
  1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2
];
const RR = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12,
  6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13,
  8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14
];
const SL = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8,
  7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5,
  11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12
];
const SR = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6,
  9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5,
  15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8
];

function rol(x, s) {
  return ((x << s) | (x >>> (32 - s))) >>> 0;
}

function add(...values) {
  let total = 0;
  for (const value of values) total = (total + value) >>> 0;
  return total;
}

function roundFn(j, x, y, z) {
  if (j < 16) return x ^ y ^ z;
  if (j < 32) return (x & y) | (~x & z);
  if (j < 48) return (x | ~y) ^ z;
  return (x & z) | (y & ~z);
}

function roundK(j) {
  return [0, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc][j >>> 4];
}

function roundKp(j) {
  return [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0][j >>> 4];
}

function ripemd128(input) {
  let total = input.length + 1;
  while (total % 64 !== 56) total += 1;
  total += 8;

  const padded = new Uint8Array(total);
  padded.set(input);
  padded[input.length] = 0x80;
  const bits = input.length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(total - 8, bits >>> 0, true);
  view.setUint32(total - 4, Math.floor(bits / 4294967296), true);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;

  for (let base = 0; base < total; base += 64) {
    const block = new DataView(padded.buffer, base, 64);
    const x = new Array(16);
    for (let i = 0; i < 16; i += 1) x[i] = block.getUint32(i * 4, true);

    let al = h0;
    let bl = h1;
    let cl = h2;
    let dl = h3;
    let ar = h0;
    let br = h1;
    let cr = h2;
    let dr = h3;

    for (let j = 0; j < 64; j += 1) {
      const tl = rol(add(al, roundFn(j, bl, cl, dl), x[RL[j]], roundK(j)), SL[j]);
      const tr = rol(add(ar, roundFn(63 - j, br, cr, dr), x[RR[j]], roundKp(j)), SR[j]);
      const nal = dl;
      const nar = dr;
      al = nal;
      ar = nar;
      const nbl = tl;
      const ncl = bl;
      const ndl = cl;
      const nbr = tr;
      const ncr = br;
      const ndr = cr;
      bl = nbl;
      cl = ncl;
      dl = ndl;
      br = nbr;
      cr = ncr;
      dr = ndr;
    }

    const t = add(h1, cl, dr);
    h1 = add(h2, dl, ar);
    h2 = add(h3, al, br);
    h3 = add(h0, bl, cr);
    h0 = t;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, true);
  outView.setUint32(4, h1, true);
  outView.setUint32(8, h2, true);
  outView.setUint32(12, h3, true);
  return out;
}

function fastDecrypt(bytes, key) {
  const out = new Uint8Array(bytes.length);
  let previous = 0x36;
  for (let i = 0; i < bytes.length; i += 1) {
    const value = bytes[i];
    let byte = ((value >> 4) | ((value & 0x0f) << 4)) & 0xff;
    byte ^= previous ^ (i & 0xff) ^ key[i % key.length];
    out[i] = byte;
    previous = value;
  }
  return out;
}

async function inflate(bytes) {
  const source = new Blob([bytes]).stream();
  const stream = source.pipeThrough(new DecompressionStream("deflate"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

function reader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    u16: (offset) => view.getUint16(offset, false),
    u32: (offset) => view.getUint32(offset, false),
    u64: (offset) => Number(view.getBigUint64(offset, false))
  };
}

function decodeHeader(text) {
  const attr = (name) => {
    const match = text.match(new RegExp(`${name}="([^"]*)"`));
    return match ? match[1] : "";
  };
  const entities = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
  const title = attr("Title").replace(/&(amp|lt|gt|quot|#39);/g, (all) => entities[all]);
  return {
    kind: /^<Library_Data/i.test(text) ? "mdd" : "mdx",
    version: attr("GeneratedByEngineVersion"),
    encrypted: Number(attr("Encrypted") || 0),
    encoding: attr("Encoding") || "UTF-8",
    title
  };
}

function textDecoder(encoding) {
  return new TextDecoder(/utf-?16/i.test(encoding) ? "utf-16le" : "utf-8");
}

async function decodeBlock(bytes, decrypt) {
  const head = reader(bytes);
  const type = head.u32(0);
  if (type === 0) return bytes.subarray(8);
  if (type !== 0x02000000) throw new Error("词典块类型不受支持");
  let payload = bytes.subarray(8);
  if (decrypt) {
    const saltBytes = bytes.subarray(4, 8);
    const seed = new Uint8Array(8);
    seed.set(saltBytes, 0);
    seed.set([0x95, 0x36, 0x00, 0x00], 4);
    payload = fastDecrypt(payload, ripemd128(seed));
  }
  return inflate(payload);
}

function parseKeyBlockInfo(bytes, count, terminator) {
  const unit = terminator;
  for (const skipTerminator of [true, false]) {
    const items = [];
    const head = reader(bytes);
    let pos = 0;
    let ok = true;
    while (pos < bytes.length) {
      if (pos + 10 > bytes.length) {
        ok = false;
        break;
      }
      const entries = head.u64(pos);
      pos += 8;
      const headLen = head.u16(pos);
      pos += 2;
      pos += headLen * unit + (skipTerminator ? terminator : 0);
      if (pos + 2 > bytes.length) {
        ok = false;
        break;
      }
      const tailLen = head.u16(pos);
      pos += 2;
      pos += tailLen * unit + (skipTerminator ? terminator : 0);
      if (pos + 16 > bytes.length) {
        ok = false;
        break;
      }
      const compressed = head.u64(pos);
      const expanded = head.u64(pos + 8);
      pos += 16;
      items.push({ entries, compressed, expanded });
    }
    if (ok && pos === bytes.length && items.length === count) return items;
  }
  throw new Error("词典索引结构无法识别");
}

function parseKeys(bytes, decoder, terminator) {
  const head = reader(bytes);
  const keys = [];
  let pos = 0;
  while (pos + 8 <= bytes.length) {
    const offset = head.u64(pos);
    pos += 8;
    let end = -1;
    if (terminator === 2) {
      for (let i = pos; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) {
          end = i;
          break;
        }
      }
    } else {
      end = bytes.indexOf(0, pos);
    }
    if (end < 0) break;
    keys.push({ key: decoder.decode(bytes.subarray(pos, end)), offset });
    pos = end + terminator;
  }
  return keys;
}

export function resourceKey(path) {
  let value = String(path || "").trim();
  const attribute = value.match(/(?:data-src-mp3|data-src|src|href)\s*=\s*["']([^"']+)["']/i);
  if (attribute) value = attribute[1];
  value = value.replace(/^sound:\/\//i, "");
  value = value.replace(/^["']+|["']+$/g, "");
  value = value.replace(/[\\/]+/g, "\\");
  if (!value.startsWith("\\")) value = `\\${value}`;
  return value;
}

export async function openMdict(fileLike) {
  const read = async (start, end) => {
    const slice = await fileLike.slice(start, end);
    if (slice instanceof Uint8Array) return slice;
    if (slice instanceof ArrayBuffer) return new Uint8Array(slice);
    if (typeof slice.arrayBuffer === "function") return new Uint8Array(await slice.arrayBuffer());
    return new Uint8Array(slice);
  };

  const size = Number(fileLike.size);
  const headerLength = reader(await read(0, 4)).u32(0);
  const headerText = new TextDecoder("utf-16le").decode(await read(4, 4 + headerLength));
  const info = decodeHeader(headerText);
  const keyEncoding = info.kind === "mdd" ? "UTF-16LE" : info.encoding;
  const keyDecoder = textDecoder(keyEncoding);
  const terminator = /utf-?16/i.test(keyEncoding) ? 2 : 1;
  const decoder = textDecoder(info.encoding);

  const summaryOffset = 4 + headerLength + 4;
  const summary = reader(await read(summaryOffset, summaryOffset + 40));
  const keyBlockCount = summary.u64(0);
  const entryCount = summary.u64(8);
  const infoExpandedSize = summary.u64(16);
  const infoSize = summary.u64(24);
  const keyBlockSize = summary.u64(32);

  const infoOffset = summaryOffset + 44;
  const infoBytes = await decodeBlock(await read(infoOffset, infoOffset + infoSize), (info.encrypted & 2) !== 0);
  if (infoBytes.length !== infoExpandedSize) throw new Error("词典索引大小不一致");
  const infoItems = parseKeyBlockInfo(infoBytes, keyBlockCount, terminator);

  const keyBlockOffset = infoOffset + infoSize;
  const keyBlockBytes = await read(keyBlockOffset, keyBlockOffset + keyBlockSize);
  const keys = [];
  const offsets = [];
  let cursor = 0;
  for (const item of infoItems) {
    const block = await decodeBlock(keyBlockBytes.subarray(cursor, cursor + item.compressed), false);
    const parsed = parseKeys(block, keyDecoder, terminator);
    for (const entry of parsed) {
      keys.push(entry.key);
      offsets.push(entry.offset);
    }
    cursor += item.compressed;
  }
  if (keys.length !== entryCount) throw new Error("词典词条数不一致");

  const recordOffset = keyBlockOffset + keyBlockSize;
  const recordHeader = reader(await read(recordOffset, recordOffset + 32));
  const recordBlockCount = recordHeader.u64(0);
  const recordInfoSize = recordHeader.u64(16);
  const recordTable = await read(recordOffset + 32, recordOffset + 32 + recordInfoSize);
  const tableReader = reader(recordTable);

  const compressedOffsets = new Array(recordBlockCount + 1);
  const expandedOffsets = new Array(recordBlockCount + 1);
  compressedOffsets[0] = recordOffset + 32 + recordInfoSize;
  expandedOffsets[0] = 0;
  for (let i = 0; i < recordBlockCount; i += 1) {
    compressedOffsets[i + 1] = compressedOffsets[i] + tableReader.u64(i * 16);
    expandedOffsets[i + 1] = expandedOffsets[i] + tableReader.u64(i * 16 + 8);
  }

  const exact = new Map();
  const loose = new Map();
  keys.forEach((key, index) => {
    if (!exact.has(key)) exact.set(key, index);
    const lower = key.toLowerCase();
    if (!loose.has(lower)) loose.set(lower, index);
  });

  const caseSensitive = /KeyCaseSensitive="Yes"/i.test(headerText);
  const compact = {
    info,
    entryCount,
    size,
    keys,
    offsets,
    compressed: compressedOffsets,
    expanded: expandedOffsets,
    caseSensitive
  };

  const indexOf = (key) => {
    const raw = String(key || "");
    if (exact.has(raw)) return exact.get(raw);
    if (caseSensitive) return -1;
    return loose.has(raw.toLowerCase()) ? loose.get(raw.toLowerCase()) : -1;
  };

  const blockOf = (offset) => {
    let low = 0;
    let high = recordBlockCount - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (expandedOffsets[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low;
  };

  const recordBytesAt = async (start, end) => {
    let block = blockOf(start);
    const pieces = [];
    let position = start;
    while (position < end) {
      const limit = Math.min(end, expandedOffsets[block + 1]);
      const compressed = await read(compressedOffsets[block], compressedOffsets[block + 1]);
      const data = await decodeBlock(compressed, false);
      const from = position - expandedOffsets[block];
      const to = limit - expandedOffsets[block];
      pieces.push(data.subarray(from, to));
      position = limit;
      block += 1;
    }
    if (pieces.length === 1) return pieces[0];
    const merged = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      merged.set(piece, offset);
      offset += piece.length;
    }
    return merged;
  };

  const entryRange = (position) => {
    const start = offsets[position];
    const end = position + 1 < keys.length ? offsets[position + 1] : expandedOffsets[recordBlockCount];
    return { start, end };
  };

  const recordBytes = (index) => {
    const range = entryRange(index);
    return recordBytesAt(range.start, range.end);
  };

  const record = async (key) => {
    const index = indexOf(key);
    if (index < 0) return null;
    const bytes = await recordBytes(index);
    return decoder.decode(bytes);
  };

  const resolve = async (key) => {
    let current = String(key || "");
    for (let hop = 0; hop <= 3; hop += 1) {
      const index = indexOf(current);
      if (index < 0) return null;
      const bytes = await recordBytes(index);
      const text = decoder.decode(bytes).replace(/\u0000+$/, "").trim();
      const link = text.match(/^@@@LINK=(.+)$/);
      if (!link) return { key: keys[index], html: text };
      current = link[1].trim();
    }
    return null;
  };

  const resource = async (key) => {
    const index = indexOf(key);
    if (index < 0) return null;
    return recordBytes(index);
  };

  return {
    info,
    entryCount,
    size,
    index: compact,
    keys: () => keys,
    has: (key) => indexOf(key) >= 0,
    hasResource: (key) => indexOf(key) >= 0,
    record,
    resolve,
    resource
  };
}

function buildReaderFromIndex(fileLike, index) {
  const read = async (start, end) => {
    const slice = await fileLike.slice(start, end);
    if (slice instanceof Uint8Array) return slice;
    if (slice instanceof ArrayBuffer) return new Uint8Array(slice);
    if (typeof slice.arrayBuffer === "function") return new Uint8Array(await slice.arrayBuffer());
    return new Uint8Array(slice);
  };

  const size = Number(fileLike.size);
  const info = index.info;
  const decoder = textDecoder(info.encoding);
  const keys = [...index.keys];
  const offsets = [...index.offsets];
  const compressedOffsets = [...index.compressed];
  const expandedOffsets = [...index.expanded];
  const recordBlockCount = compressedOffsets.length - 1;

  const exact = new Map();
  const loose = new Map();
  keys.forEach((key, position) => {
    if (!exact.has(key)) exact.set(key, position);
    const lower = key.toLowerCase();
    if (!loose.has(lower)) loose.set(lower, position);
  });

  const caseSensitive = index.caseSensitive === true;
  const indexOf = (key) => {
    const raw = String(key || "");
    if (exact.has(raw)) return exact.get(raw);
    if (caseSensitive) return -1;
    const lower = raw.toLowerCase();
    return loose.has(lower) ? loose.get(lower) : -1;
  };

  const blockOf = (offset) => {
    let low = 0;
    let high = recordBlockCount - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (expandedOffsets[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low;
  };

  const recordBytesAt = async (start, end) => {
    let block = blockOf(start);
    const pieces = [];
    let position = start;
    while (position < end) {
      const limit = Math.min(end, expandedOffsets[block + 1]);
      const compressed = await read(compressedOffsets[block], compressedOffsets[block + 1]);
      const data = await decodeBlock(compressed, false);
      const from = position - expandedOffsets[block];
      const to = limit - expandedOffsets[block];
      pieces.push(data.subarray(from, to));
      position = limit;
      block += 1;
    }
    if (pieces.length === 1) return pieces[0];
    const merged = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      merged.set(piece, offset);
      offset += piece.length;
    }
    return merged;
  };

  const entryRange = (position) => {
    const start = offsets[position];
    const end = position + 1 < keys.length ? offsets[position + 1] : expandedOffsets[recordBlockCount];
    return { start, end };
  };

  const recordBytes = (position) => {
    const range = entryRange(position);
    return recordBytesAt(range.start, range.end);
  };

  const record = async (key) => {
    const position = indexOf(key);
    if (position < 0) return null;
    const bytes = await recordBytes(position);
    return decoder.decode(bytes).replace(/\u0000+$/, "").trim();
  };

  const resolve = async (key) => {
    let current = String(key || "");
    for (let hop = 0; hop <= 3; hop += 1) {
      const position = indexOf(current);
      if (position < 0) return null;
      const bytes = await recordBytes(position);
      const text = decoder.decode(bytes).replace(/\u0000+$/, "").trim();
      const link = text.match(/^@@@LINK=(.+)$/);
      if (!link) return { key: keys[position], html: text };
      current = link[1].trim();
    }
    return null;
  };

  const resource = async (key) => {
    const position = indexOf(key);
    if (position < 0) return null;
    return recordBytes(position);
  };

  return {
    info,
    entryCount: index.entryCount,
    size,
    keys: () => keys,
    has: (key) => indexOf(key) >= 0,
    hasResource: (key) => indexOf(key) >= 0,
    record,
    resolve,
    resource
  };
}

export async function index(fileLike) {
  const reader = await openMdict(fileLike);
  return reader.index;
}

export function openMdictFromIndex(fileLike, index) {
  const reader = buildReaderFromIndex(fileLike, index);
  reader.index = {
    ...index,
    keys: reader.keys(),
    offsets: [...index.offsets],
    compressed: [...index.compressed],
    expanded: [...index.expanded]
  };
  return reader;
}
