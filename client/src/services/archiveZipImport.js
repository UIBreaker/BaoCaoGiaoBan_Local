import JSZip from 'jszip';

const maxBytes = 48 * 1024 * 1024;
const raster = /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]+=*$/i;

function readEntry(entry, type, budget) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    entry.internalStream(type)
      .on('data', function (chunk) {
        budget.bytes -= chunk.length;
        if (budget.bytes < 0) {
          this.pause();
          reject(new Error('Dữ liệu giải nén vượt quá dung lượng cho phép.'));
        } else {
          chunks.push(chunk);
        }
      }).on('error', reject).on('end', () => resolve(chunks)).resume();
  });
}

async function imageDataUrl(entry, budget) {
  const chunks = await readEntry(entry, 'uint8array', budget);
  const blob = new Blob(chunks);
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const sig = String.fromCharCode(...header);
  const mime = sig.startsWith('\xff\xd8\xff') ? 'jpeg'
    : sig.startsWith('\x89PNG\r\n\x1a\n') ? 'png'
    : /^GIF8[79]a/.test(sig) ? 'gif'
    : sig.startsWith('RIFF') && sig.slice(8) === 'WEBP' ? 'webp' : '';
  if (!mime) throw new Error('ZIP chứa ảnh không hợp lệ.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(new Blob(chunks, { type: 'image/' + mime }));
  });
}

export async function readArchiveZip(file) {
  if (file.size > maxBytes) throw new Error('Tệp ZIP vượt quá 48 MB.');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const raw = Object.values(zip.files).filter(e => !e.dir &&
    /^BaoCaoGiaoBan_\d{4}-\d{2}-\d{2}\/07_DuLieuGiaoBan_RawData\.json$/.test(e.name) &&
    (!e.unsafeOriginalName || e.unsafeOriginalName === e.name));
  if (raw.length !== 1) throw new Error('ZIP phải chứa đúng một tệp dữ liệu gốc của một ngày.');
  const budget = { bytes: maxBytes };
  const archive = JSON.parse((await readEntry(raw[0], 'string', budget)).join(''));
  const folder = raw[0].name.split('/')[0];
  if (folder !== 'BaoCaoGiaoBan_' + archive?.date) throw new Error('Ngày trong thư mục ZIP và dữ liệu gốc không trùng nhau.');
  const dateInFilename = /^BaoCaoGiaoBan_Ngay_(\d{4}-\d{2}-\d{2})\.zip$/i.exec(file.name);
  if (dateInFilename && dateInFilename[1] !== archive.date) throw new Error('Ngày trên tên ZIP và dữ liệu gốc không trùng nhau.');
  if (!Array.isArray(archive.imagesList)) throw new Error('ZIP thiếu danh mục ảnh.');

  const replacements = new Map();
  const imageFolder = folder + '/05_HinhAnh_LamSang_Va_CLS/';
  for (const [index, image] of archive.imagesList.entries()) {
    if (raster.test(image?.url)) continue;
    if (!/^https?:\/\//i.test(image?.url || '')) throw new Error('ZIP có đường dẫn ảnh không hợp lệ.');
    const clean = (label, fallback) => (typeof label === 'string' && label ? label : fallback).replace(/[^a-zA-Z0-9]/g, '_');
    const path = `${imageFolder}${String(index + 1).padStart(2, '0')}_${clean(image.caseType, 'Anh')}_${clean(image.patientName, 'BenhNhan')}.jpg`;
    const entry = zip.file(path);
    if (!entry || (entry.unsafeOriginalName && entry.unsafeOriginalName !== path)) {
      throw new Error('ZIP còn ảnh chỉ có liên kết bên ngoài và thiếu tệp ảnh. Chưa nạp ngày này.');
    }
    if (!replacements.has(image.url)) replacements.set(image.url, await imageDataUrl(entry, budget));
    image.url = replacements.get(image.url);
  }
  if (replacements.size) {
    for (const key of ['transferCases', 'surgeryCases', 'deathCases', 'criticalCases']) {
      for (const row of archive[key] || []) {
        if (row.images == null) continue;
        const raw = typeof row.images === 'string' ? JSON.parse(row.images) : row.images;
        const replace = image => {
          if (typeof image === 'string') return replacements.get(image) || image;
          if (image?.url && replacements.has(image.url)) return { ...image, url: replacements.get(image.url) };
          if (image?.src && replacements.has(image.src)) return { ...image, src: replacements.get(image.src) };
          return image;
        };
        row.images = Array.isArray(raw) ? raw.map(replace) : replace(raw);
      }
    }
  }
  if (new Blob([JSON.stringify(archive)]).size > maxBytes) throw new Error('Dữ liệu ngày vượt quá 48 MB sau khi nạp ảnh.');
  return archive;
}
