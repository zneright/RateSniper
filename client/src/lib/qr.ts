// A made-up GCash account, so anyone can try a QR payout without a code of their own.
export const SAMPLE_QR =
  '00020101021127580012com.p2pqrpay0111GXCHPHM2XXX0208999644030411091700000005204601653036085802PH5910MARIA CRUZ6006MANILA63048647';

// Finds the QR code in a picture. Phone screenshots are big, so it tries a smaller copy first.
export async function readQrImage(file: File): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const image = await createImageBitmap(file);
  try {
    for (const size of [900, 1600]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      const w = Math.max(1, Math.round(image.width * scale));
      const h = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(image, 0, 0, w, h);
      const hit = jsQR(ctx.getImageData(0, 0, w, h).data, w, h);
      if (hit?.data) return hit.data;
      if (scale === 1) break;
    }
    return null;
  } finally {
    image.close();
  }
}
