export async function compressImageFile(
  file: File,
  maxDim = 760,
  quality = 0.76,
  maxDataUrlLength = 280_000
): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const steps: Array<[number, number]> = [
        [maxDim, quality],
        [Math.min(maxDim, 620), Math.min(quality, 0.68)],
        [Math.min(maxDim, 480), Math.min(quality, 0.56)],
        [Math.min(maxDim, 360), 0.45],
      ];
      let best = rawUrl;
      for (const [dim, q] of steps) {
        const scale = Math.min(1, dim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        best = canvas.toDataURL('image/jpeg', q);
        if (best.length <= maxDataUrlLength) {
          resolve(best);
          return;
        }
      }
      resolve(best);
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}
