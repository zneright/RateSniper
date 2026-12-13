import type { Pair } from './types';

// Made-up accounts, so anyone can try a QR payout without a code of their own.
export const SAMPLE_QR: Partial<Record<Pair, string>> = {
  'USD/PHP': '00020101021127580012com.p2pqrpay0111GXCHPHM2XXX0208999644030411091700000005204601653036085802PH5910MARIA CRUZ6006MANILA63048647',
  'USD/BRL': '00020101021126430014br.gov.bcb.pix0121ana.silva@example.com5204000053039865802BR5909ANA SILVA6009SAO PAULO630476DC',
  'USD/ARS': '00020101021143300016com.mercadolibre0106sample50150011271234567845126002200000031000123456789075204000053030325802AR5911SOFIA GOMEZ6012BUENOS AIRES63044EF2',
  'USD/PEN': '00020101021139323f7a6c0b1d2e4f5a8b9c0d1e2f3a4b5c5204000053036045802PE5911ROSA QUISPE6004LIMA63043490',
  'USD/COP': '00020101021126310014CO.COM.RBM.LLA0409@LUCIA1235204000053031705802CO5911LUCIA LOPEZ6006BOGOTA630458ED',
};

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
