const fs = require('node:fs');
const path = require('node:path');
const { Writable } = require('node:stream');

function createLog(filename, { maxBytes = 10 * 1024 * 1024, files = 14 } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(files) || files < 1) throw new Error('Invalid log limits.');
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  let size = fs.existsSync(filename) ? fs.statSync(filename).size : 0;
  if (size > maxBytes) {
    const tail = Buffer.alloc(maxBytes);
    const descriptor = fs.openSync(filename, 'r');
    try { fs.readSync(descriptor, tail, 0, maxBytes, size - maxBytes); } finally { fs.closeSync(descriptor); }
    fs.writeFileSync(filename, tail); size = maxBytes;
  }
  function rotate() {
    for (let n = files - 1; n >= 1; n--) {
      const target = `${filename}.${n}`;
      if (n === files - 1 && fs.existsSync(target)) fs.unlinkSync(target);
      const source = n === 1 ? filename : `${filename}.${n - 1}`;
      if (fs.existsSync(source)) fs.renameSync(source, target);
    }
    if (files === 1 && fs.existsSync(filename)) fs.unlinkSync(filename);
    size = 0;
  }
  return new Writable({ write(chunk, _encoding, done) {
    try {
      for (let offset = 0; offset < chunk.length;) {
        if (size >= maxBytes) rotate();
        const end = Math.min(chunk.length, offset + maxBytes - size);
        fs.appendFileSync(filename, chunk.subarray(offset, end));
        size += end - offset;
        offset = end;
      }
      done();
    } catch (error) { done(error); }
  } });
}

module.exports = { createLog };
