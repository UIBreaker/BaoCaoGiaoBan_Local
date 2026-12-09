const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { createCipheriv, createDecipheriv, randomBytes, scryptSync } = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const magic = Buffer.from('GIAOBAN1');
const headerSize = magic.length + 16 + 12;
const tagSize = 16;

async function passwordFromInput() {
  const parts = [];
  let size = 0;
  for await (const bytes of process.stdin) {
    size += bytes.length;
    if (size > 4096) throw new Error();
    parts.push(bytes);
  }
  const bytes = Buffer.concat(parts);
  for (const part of parts) part.fill(0);
  let start = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  let length = bytes.length;
  if (bytes[length - 1] === 10) length--;
  if (bytes[length - 1] === 13) length--;
  if (length - start < 12) {
    bytes.fill(0);
    throw new Error();
  }
  return bytes.subarray(start, length);
}

function cipherFor(action, header, password) {
  const key = scryptSync(password, header.subarray(8, 24), 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
  try {
    const create = action === 'encrypt' ? createCipheriv : createDecipheriv;
    const cipher = create('aes-256-gcm', key, header.subarray(24), { authTagLength: tagSize });
    cipher.setAAD(header);
    return cipher;
  } finally {
    key.fill(0);
  }
}

async function encrypt(source, target, password) {
  const header = Buffer.concat([magic, randomBytes(28)]);
  const cipher = cipherFor('encrypt', header, password);
  const temp = target + '.' + randomBytes(12).toString('hex') + '.giaoban.part';
  await fsp.writeFile(temp, header, { flag: 'wx' });
  try {
    await pipeline(fs.createReadStream(source), cipher, fs.createWriteStream(temp, { flags: 'a' }));
    await fsp.appendFile(temp, cipher.getAuthTag());
    await fsp.copyFile(temp, target, fs.constants.COPYFILE_EXCL);
  } finally {
    await fsp.unlink(temp);
  }
}

async function decrypt(source, target, password) {
  const file = await fsp.open(source, 'r');
  let created = false;
  try {
    const { size } = await file.stat();
    if (size <= headerSize + tagSize) throw new Error();
    const header = Buffer.alloc(headerSize);
    const tag = Buffer.alloc(tagSize);
    if ((await file.read(header, 0, headerSize, 0)).bytesRead !== headerSize ||
        !header.subarray(0, magic.length).equals(magic) ||
        (await file.read(tag, 0, tagSize, size - tagSize)).bytesRead !== tagSize) throw new Error();
    const cipher = cipherFor('decrypt', header, password);
    cipher.setAuthTag(tag);
    const output = await fsp.open(target, 'wx');
    created = true;
    await pipeline(file.createReadStream({ start: headerSize, end: size - tagSize - 1, autoClose: false }),
      cipher, output.createWriteStream());
  } catch (error) {
    if (created) await fsp.unlink(target);
    throw error;
  } finally {
    await file.close();
  }
}

async function main() {
  const [action, source, target] = process.argv.slice(2);
  if (!['encrypt', 'decrypt'].includes(action) || !source || !target) throw new Error();
  const password = await passwordFromInput();
  try {
    await (action === 'encrypt' ? encrypt : decrypt)(source, target, password);
  } finally {
    password.fill(0);
  }
}

if (require.main === module) main().catch(() => { process.exitCode = 1; });
module.exports = { encrypt, decrypt };
