import { md5 } from 'js-md5';

/** Equivalent to Java's UUID.nameUUIDFromBytes(name.toByteArray(UTF_8)). */
export function nameUuid(name: string): string {
  const b = new Uint8Array(md5.arrayBuffer(new TextEncoder().encode(name)));
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
