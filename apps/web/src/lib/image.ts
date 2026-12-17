/** Centre-crops and resizes a picture in the browser, so only a small WebP (or JPEG where WebP cannot be encoded) is uploaded. */
export const IMAGE_SPECS = {
  avatar: { width: 400, height: 400, maxBytes: 280 * 1024 },
  cover: { width: 1500, height: 500, maxBytes: 950 * 1024 },
} as const;

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
export const IMAGE_ACCEPT = ACCEPT.join(",");

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
}

export async function prepareImage(file: File, kind: keyof typeof IMAGE_SPECS): Promise<Blob> {
  if (!ACCEPT.includes(file.type)) throw new Error("Use a JPEG, PNG or WebP picture.");
  if (file.size > 15 * 1024 * 1024) throw new Error("That picture is over 15 MB. Pick a smaller one.");
  const spec = IMAGE_SPECS[kind];
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("That file could not be read as a picture.");
  });
  const scale = Math.max(spec.width / bmp.width, spec.height / bmp.height);
  const w = Math.min(spec.width, Math.round(bmp.width * scale));
  const h = Math.min(spec.height, Math.round(bmp.height * scale));
  const sw = w / scale;
  const sh = h / scale;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, w, h);
  bmp.close();
  for (const q of [0.86, 0.76, 0.64, 0.5]) {
    let blob = await toBlob(canvas, "image/webp", q);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", q);
    if (blob && blob.size <= spec.maxBytes) return blob;
  }
  throw new Error("That picture is too detailed to fit. Try another one.");
}
