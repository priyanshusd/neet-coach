// Turn photos / PDFs into upright, compressed JPEG pages ready for upload.

const MAX_SIDE = 2200; // enough to read small handwriting marks
const QUALITY = 0.85;
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not compress image'))), 'image/jpeg', QUALITY),
  );
}

async function drawScaled(source, w, h, rotate = 0) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  const swap = rotate % 180 !== 0;
  canvas.width = swap ? ch : cw;
  canvas.height = swap ? cw : ch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(source, -cw / 2, -ch / 2, cw, ch);
  return canvasToBlob(canvas);
}

async function imageFileToJpeg(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Fallback via <img> (older Safari)
    const url = URL.createObjectURL(file);
    bmp = await new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error(`Can't read ${file.name}. If it's a HEIC photo, share it as JPEG.`));
      img.src = url;
    });
  }
  return drawScaled(bmp, bmp.width, bmp.height);
}

async function pdfToJpegs(file, onPage) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    onPage?.(p, doc.numPages);
    const page = await doc.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, MAX_SIDE / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    out.push(await canvasToBlob(canvas));
  }
  return out;
}

/** files -> [{ blob, url, name }] in selection order. */
export async function filesToPages(files, onStatus) {
  const pages = [];
  const list = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const f of list) {
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      const blobs = await pdfToJpegs(f, (p, n) => onStatus?.(`Converting ${f.name}: page ${p}/${n}`));
      blobs.forEach((b, i) => pages.push({ blob: b, url: URL.createObjectURL(b), name: `${f.name} p${i + 1}` }));
    } else if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
      onStatus?.(`Preparing ${f.name}…`);
      const b = await imageFileToJpeg(f);
      pages.push({ blob: b, url: URL.createObjectURL(b), name: f.name });
    }
  }
  return pages;
}

/** Rotate a prepared page by 90° clockwise. */
export async function rotatePage(page) {
  const bmp = await createImageBitmap(page.blob);
  const blob = await drawScaled(bmp, bmp.width, bmp.height, 90);
  URL.revokeObjectURL(page.url);
  return { ...page, blob, url: URL.createObjectURL(blob) };
}
