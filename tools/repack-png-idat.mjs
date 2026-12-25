import { crc32, deflateSync, inflateSync } from 'node:zlib';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pageSize = 65_536;
const maxInflatedBytes = 16 * 1024 * 1024;

function idat(payload) {
  const out = Buffer.allocUnsafe(payload.length + 12);
  out.writeUInt32BE(payload.length, 0);
  out.write('IDAT', 4, 'ascii');
  payload.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, out.length - 4)), out.length - 4);
  return out;
}

/** Losslessly re-encode only IDAT bytes for plain, noninterlaced RGBA8 PNGs. */
export function repackRgbaPng(input) {
  if (!input.subarray(0, signature.length).equals(signature)) return input;
  let header, end, scanlineSize, rawSize;
  const payload = [];
  for (let start = signature.length; start < input.length;) {
    if (input.length - start < 12) return input;
    const size = input.readUInt32BE(start), data = start + 8;
    if (size > input.length - data - 4) return input;
    const crcAt = data + size, next = crcAt + 4;
    if (crc32(input.subarray(start + 4, crcAt)) !== input.readUInt32BE(crcAt)) return input;
    const kind = input.toString('latin1', start + 4, data);
    if (!header && kind === 'IHDR' && size === 13) {
      const width = input.readUInt32BE(data), height = input.readUInt32BE(data + 4);
      if (!width || !height || !input.subarray(data + 8, crcAt).equals(Buffer.from([8, 6, 0, 0, 0]))) return input;
      scanlineSize = 1 + width * 4;
      if (height > Math.floor(maxInflatedBytes / scanlineSize)) return input;
      rawSize = scanlineSize * height;
      header = input.subarray(start, next);
    } else if (header && kind === 'IDAT') {
      payload.push(input.subarray(data, crcAt));
    } else if (payload.length && kind === 'IEND' && size === 0 && next === input.length) {
      end = input.subarray(start, next);
    } else return input;
    start = next;
  }
  if (!end) return input;
  const compressed = Buffer.concat(payload);
  let raw;
  try {
    const decoded = inflateSync(compressed, { maxOutputLength: rawSize, info: true });
    if (decoded.engine.bytesWritten !== compressed.length) return input;
    raw = decoded.buffer;
  } catch {
    return input;
  }
  if (raw.length !== rawSize) return input;
  for (let i = 0; i < raw.length; i += scanlineSize) if (raw[i] > 4) return input;
  const smaller = deflateSync(raw, { level: 9, memLevel: 9 });
  if (smaller.length + Math.ceil(smaller.length / pageSize) * 12 + signature.length + header.length + end.length >= input.length) return input;
  const chunks = [];
  for (let offset = 0; offset < smaller.length; offset += pageSize) chunks.push(idat(smaller.subarray(offset, offset + pageSize)));
  return Buffer.concat([signature, header, ...chunks, end]);
}
