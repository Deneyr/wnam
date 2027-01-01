/** Icons chosen on the computer: redrawn as small square images, the only form accepted in a world file. */
import { cleanText } from '../core/annotations.js';
import { ICON_SIZES, isIconSrc } from '../core/custom-icons.js';
import { FileError } from '../core/schema.js';

const MAX_FILE = 10 * 1024 * 1024;
const TYPES = /^image\/(png|jpeg|webp|gif|svg\+xml)$/;
const PICTO = 0.68; // share of the token taken up by a cut-out pictogram

/** Opens the file picker. Returns [{ name, src }], empty if the GM backs out; throws FileError otherwise. */
export function pickIcons() {
  return new Promise((ok, ko) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml', multiple: true });
    input.addEventListener('change', () => { Promise.all([...input.files].map(readIcon)).then(ok, ko); });
    input.addEventListener('cancel', () => ok([]));
    input.click();
  });
}

async function readIcon(file) {
  if (!TYPES.test(file.type)) throw new FileError(tr('« {name} » n’est pas une image utilisable (PNG, JPEG, WebP, GIF ou SVG).', { name: file.name }));
  if (file.size > MAX_FILE) throw new FileError(tr('« {name} » dépasse 10 Mo.', { name: file.name }));
  const image = await load(file);
  const full = fillsDisc(image);
  let src;
  for (const size of ICON_SIZES) if ((src = shrink(image, size, full))) break;
  if (!src) throw new FileError(tr('« {name} » n’a pas pu être convertie.', { name: file.name }));
  return { name: cleanText(file.name.replace(/\.[^.]+$/, ''), 40), src };
}

/** Square image of this size, or undefined if it is still too heavy. */
function shrink(image, size, full) {
  const w = image.naturalWidth || size, h = image.naturalHeight || size;
  // Portrait or round token: it fills the token. Cut-out pictogram: it fits inside, with a margin.
  const k = full ? size / Math.min(w, h) : (size * PICTO) / Math.max(w, h);
  const { canvas, ctx } = blank(size);
  ctx.drawImage(image, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
  // A browser that cannot write WebP answers with a PNG.
  for (const format of [['image/webp', 0.9], ['image/webp', 0.75], ['image/png']]) { const src = canvas.toDataURL(...format); if (isIconSrc(src)) return src; }
}

/** Does the image cover nearly the whole disc of the token? */
function fillsDisc(image, size = 32) {
  const { ctx } = blank(size);
  ctx.drawImage(image, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  let inside = 0, solid = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) > size * 0.45) continue;
    inside++;
    if (data[(y * size + x) * 4 + 3] > 200) solid++;
  }
  return solid / inside > 0.92;
}

const blank = (size) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
};

/** Read as an image, never as a document: an SVG can neither run a script nor load anything. */
const load = (file) => new Promise((ok, ko) => {
  const fail = () => ko(new FileError(tr('« {name} » est illisible.', { name: file.name })));
  const reader = new FileReader();
  reader.onerror = fail;
  reader.onload = () => {
    const image = new Image();
    image.onload = () => ok(image);
    image.onerror = fail;
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});
