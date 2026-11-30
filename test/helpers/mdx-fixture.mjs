function u16(value) {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, false);
  return bytes;
}

function u32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}

function u64(value) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), false);
  return bytes;
}

function utf16(text) {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i += 1) view.setUint16(i * 2, text.charCodeAt(i), true);
  return bytes;
}

function join(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function block(payload) {
  return join([u32(0), u32(0), payload]);
}

export function buildMdx(records) {
  const header = utf16(
    `<Dictionary GeneratedByEngineVersion="2.0" RequiredEngineVersion="2.0" Encrypted="0" Encoding="UTF-8" KeyCaseSensitive="No" Title="Fixture" Description="fixture"/>`
  );
  const offsets = [];
  let total = 0;
  for (const item of records) {
    offsets.push(total);
    total += new TextEncoder().encode(item.html).length;
  }

  const keyPayload = join(
    records.map((item, index) =>
      join([u64(offsets[index]), new TextEncoder().encode(item.key), new Uint8Array([0])])
    )
  );
  const keyBlock = block(keyPayload);

  const recordPayload = join(records.map((item) => new TextEncoder().encode(item.html)));
  const recordBlock = block(recordPayload);

  const first = new TextEncoder().encode(records[0].key);
  const last = new TextEncoder().encode(records[records.length - 1].key);
  const infoItem = join([
    u64(records.length),
    u16(first.length),
    first,
    new Uint8Array([0]),
    u16(last.length),
    last,
    new Uint8Array([0]),
    u64(keyBlock.length),
    u64(keyPayload.length)
  ]);
  const info = block(infoItem);

  const recordInfo = join([
    u64(1),
    u64(records.length),
    u64(16),
    u64(recordBlock.length),
    u64(recordBlock.length),
    u64(recordPayload.length)
  ]);

  return join([
    u32(header.length),
    header,
    u32(0),
    u64(1),
    u64(records.length),
    u64(infoItem.length),
    u64(info.length),
    u64(keyBlock.length),
    u32(0),
    info,
    keyBlock,
    recordInfo,
    recordBlock
  ]);
}

export function memoryFile(bytes, name = "") {
  return {
    name,
    size: bytes.length,
    slice(start, end) {
      return bytes.slice(start, end);
    }
  };
}
