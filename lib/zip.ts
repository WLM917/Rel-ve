import { createCipheriv, createHmac, pbkdf2Sync, randomBytes } from 'crypto';
import { deflateRawSync } from 'zlib';

// Un fichier .zip simple (plusieurs fichiers, compressés), pour « Télécharger toutes nos données ».
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

// Chiffrement AES-256 du format WinZip (AE-2), lu par 7-Zip, Keka, The Unarchiver, WinZip, WinRAR :
// clés tirées du mot de passe (PBKDF2-SHA1, sel aléatoire par fichier), AES en mode compteur, empreinte HMAC-SHA1 pour vérifier.
function aes(data: Buffer, password: string) {
  const salt = randomBytes(16);
  const k = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, 66, 'sha1');
  const key = k.subarray(0, 32), macKey = k.subarray(32, 64), check = k.subarray(64, 66);
  const blocks = Math.ceil(data.length / 16);
  const counters = Buffer.alloc(blocks * 16);
  for (let i = 0; i < blocks; i++) counters.writeUInt32LE((i + 1) >>> 0, i * 16);
  const ecb = createCipheriv('aes-256-ecb', key, null);
  ecb.setAutoPadding(false);
  const stream = ecb.update(counters);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ stream[i];
  const mac = createHmac('sha1', macKey).update(out).digest().subarray(0, 10);
  return Buffer.concat([salt, check, out, mac]);
}
const aesExtra = (method: number) => { const x = Buffer.alloc(11); x.writeUInt16LE(0x9901, 0); x.writeUInt16LE(7, 2); x.writeUInt16LE(2, 4); x.write('AE', 6, 'latin1'); x.writeUInt8(3, 8); x.writeUInt16LE(method, 9); return x; };

export function zip(files: { name: string; data: Buffer | string }[], when = new Date(), password?: string) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const { time, date } = dosTime(when);
  for (const f of files) {
    const raw = typeof f.data === 'string' ? Buffer.from(f.data, 'utf8') : f.data;
    const packed = deflateRawSync(raw);
    const useDeflate = packed.length < raw.length;
    const method = useDeflate ? 8 : 0;
    const body = password ? aes(useDeflate ? packed : raw, password) : useDeflate ? packed : raw;
    const extra = password ? aesExtra(method) : Buffer.alloc(0);
    const name = Buffer.from(f.name, 'utf8');
    const crc = password ? 0 : crc32(raw); // AE-2 : l'empreinte HMAC remplace le CRC
    const flags = 0x0800 | (password ? 1 : 0); // noms en UTF-8, fichier chiffré
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(password ? 51 : 20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(password ? 99 : method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(extra.length, 28);
    parts.push(local, name, extra, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(password ? 51 : 20, 4);
    c.writeUInt16LE(password ? 51 : 20, 6);
    c.writeUInt16LE(flags, 8);
    c.writeUInt16LE(password ? 99 : method, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(offset, 42);
    central.push(c, name, extra);
    offset += local.length + name.length + extra.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** Une ligne de CSV (séparateur « ; », pour Excel en français), sans formule possible. */
export const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[;"\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
};
export const csv = (head: string[], rows: unknown[][]) => '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
