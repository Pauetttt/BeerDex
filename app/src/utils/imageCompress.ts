import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

export interface CompressedImageResult {
  uri: string;
  base64: string;
  width: number;
  height: number;
}

const PHOTO_MAX_WIDTH = 600;
const PHOTO_JPEG_QUALITY = 0.7;
const ANTICHEAT_MAX_WIDTH = 448;
const ANTICHEAT_JPEG_QUALITY = 0.55;

function compressOnWeb(
  uri: string,
  maxWidth: number,
  quality: number
): Promise<CompressedImageResult> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const targetWidth = img.width > maxWidth ? maxWidth : img.width;
      const scale = targetWidth / img.width;
      const targetHeight = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar el lienzo de compresión.'));
        return;
      }

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({
        uri: dataUrl,
        base64: dataUrl,
        width: targetWidth,
        height: targetHeight,
      });
    };
    img.onerror = () => reject(new Error('No se pudo cargar la imagen para comprimirla.'));
    img.src = uri;
  });
}

async function compressImage(
  uri: string,
  maxWidth: number,
  quality: number
): Promise<CompressedImageResult> {
  if (Platform.OS === 'web') {
    return compressOnWeb(uri, maxWidth, quality);
  }

  const context = ImageManipulator.manipulate(uri, { maxWidth });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    compress: quality,
    format: SaveFormat.JPEG,
    base64: true,
  });

  const base64DataUri = saved.base64
    ? `data:image/jpeg;base64,${saved.base64}`
    : saved.uri;

  return {
    uri: saved.uri,
    base64: base64DataUri,
    width: saved.width,
    height: saved.height,
  };
}

export async function compressBeerPhoto(uri: string): Promise<CompressedImageResult> {
  return compressImage(uri, PHOTO_MAX_WIDTH, PHOTO_JPEG_QUALITY);
}

/** Comprime el fotograma de verificación antitrampas a 448 px para minimizar tokens visuales. */
export async function compressAntiCheatFrame(uri: string): Promise<string | undefined> {
  try {
    const res = await compressImage(uri, ANTICHEAT_MAX_WIDTH, ANTICHEAT_JPEG_QUALITY);
    return res.base64;
  } catch {
    return undefined;
  }
}
