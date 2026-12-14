import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

// Same limits as the website: long edge 1600px, JPEG quality 0.8.
const MAX_EDGE_PX = 1600;
const JPEG_QUALITY = 0.8;

export type Photo = { uri: string; base64: string };
export type PickResult = { photo: Photo } | { cancelled: true } | { denied: true };

/** Shrinks a picture to an upload-sized JPEG. The base64 copy is what the naming service reads. */
async function compress(uri: string, width: number, height: number): Promise<Photo> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > MAX_EDGE_PX) context.resize(width >= height ? { width: MAX_EDGE_PX } : { height: MAX_EDGE_PX });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
  return { uri: saved.uri, base64: saved.base64 ?? "" };
}

export async function takePhoto(): Promise<PickResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { denied: true };
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
  if (result.canceled || !result.assets[0]) return { cancelled: true };
  const asset = result.assets[0];
  return { photo: await compress(asset.uri, asset.width, asset.height) };
}

export async function choosePhoto(): Promise<PickResult> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
  if (result.canceled || !result.assets[0]) return { cancelled: true };
  const asset = result.assets[0];
  return { photo: await compress(asset.uri, asset.width, asset.height) };
}
