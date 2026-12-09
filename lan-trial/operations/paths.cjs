const fs = require('node:fs');
const path = require('node:path');

let root = __dirname;
while (!fs.existsSync(path.join(root, 'server', 'src', 'app.js'))) {
  const parent = path.dirname(root);
  if (parent === root) throw new Error('Cannot locate the Giao ban application.');
  root = parent;
}

function dataDirectory(value = process.env.GIAOBAN_DATA_DIR || 'C:\\BaoCaoGiaoBan_Data') {
  if (!path.isAbsolute(value)) throw new Error('GIAOBAN_DATA_DIR must be an absolute path.');
  const state = path.resolve(value);
  let repository = root;
  while (!fs.existsSync(path.join(repository, '.git')) && path.dirname(repository) !== repository) repository = path.dirname(repository);
  if (fs.existsSync(path.join(repository, '.git'))) {
    const relative = path.relative(repository, state);
    if (!relative || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) throw new Error('Data cannot be inside the repository.');
  }
  const relative = path.relative(root, state);
  if (!relative || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) || state === path.parse(state).root) {
    throw new Error('The data directory must be outside the application/repository and cannot be a drive root.');
  }
  // Resolve existing ancestors to reject junctions pointing back into the application.
  let existing = state;
  while (!fs.existsSync(existing)) { const parent = path.dirname(existing); if (parent === existing) throw new Error('Data volume is unavailable.'); existing = parent; }
  const real = fs.realpathSync.native(existing);
  const inside = path.relative(fs.realpathSync.native(root), real);
  if (!inside || (!inside.startsWith('..' + path.sep) && !path.isAbsolute(inside))) {
    throw new Error('Data directory ancestor resolves inside the application.');
  }
  return state;
}

const state = dataDirectory();
if (process.platform === 'win32' && /[^\x20-\x7e]/.test(state)) {
  throw new Error('MySQL Windows needs a short ASCII data path, e.g. C:\\BaoCaoGiaoBan_Data. Backup destinations may use Unicode.');
}
module.exports = { root, state, logs: path.join(state, 'logs'), backups: path.join(state, 'backups'), dataDirectory };
