/**
 * 端末の写真・ファイルを選んで、指示の添付にする。
 *
 * モデルが読める画像は png / jpeg / gif / webp で、大きすぎると断られるので、大きい画像と HEIC などは
 * 長辺 2,000px までの JPEG に直す。選ぶ画面は OS のものなので、写真への許可は求めない。
 */

import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { attachmentKey, base64Size, DraftAttachment, formatSize, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from './attachments';

const MAX_IMAGE_SIDE = 2_000;
/** これより大きい画像は縮める (サーバーがモデルに見せるのは 3.7 MB まで) */
const MAX_IMAGE_BYTES = 3_500_000;
const MODEL_IMAGE = /^image\/(png|jpe?g|gif|webp)$/i;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|heic|heif|avif|bmp|tiff?)$/i;

const readBase64 = async (uri: string): Promise<string> => {
	if (Platform.OS !== 'web') return new File(uri).base64();
	const blob = await (await fetch(uri)).blob();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(reader.error ?? new Error('ファイルを読めませんでした'));
		reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
		reader.readAsDataURL(blob);
	});
};

type Picked = { uri: string; name: string; mime: string; width?: number; height?: number };

const toFile = async (picked: Picked, kind: 'image' | 'file'): Promise<DraftAttachment> => {
	const base64 = await readBase64(picked.uri);
	return { key: attachmentKey(), kind, name: picked.name, size: base64Size(base64), base64, ...(kind === 'image' ? { previewUri: picked.uri } : {}) };
};

const toImage = async (picked: Picked): Promise<DraftAttachment> => {
	const supported = MODEL_IMAGE.test(picked.mime);
	const side = Math.max(picked.width ?? 0, picked.height ?? 0);
	if (supported && side <= MAX_IMAGE_SIDE) {
		const original = await toFile(picked, 'image');
		// GIF は縮めると動かなくなるので、そのまま送る
		if (original.size <= MAX_IMAGE_BYTES || /gif/i.test(picked.mime)) return original;
	}
	const image = await ImageManipulator.manipulate(picked.uri).renderAsync();
	const longest = Math.max(image.width, image.height);
	const small = longest > MAX_IMAGE_SIDE
		? await ImageManipulator.manipulate(image).resize(image.width >= image.height ? { width: MAX_IMAGE_SIDE } : { height: MAX_IMAGE_SIDE }).renderAsync()
		: image;
	const saved = await small.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
	return toFile({ uri: saved.uri, mime: 'image/jpeg', name: `${picked.name.replace(/\.[^.]*$/, '')}.jpg` }, 'image');
};

/** 写真を選ぶ。やめたら空。 */
export const pickImages = async (room: number): Promise<DraftAttachment[]> => {
	const result = await ImagePicker.launchImageLibraryAsync({
		mediaTypes: ['images'],
		allowsMultipleSelection: true,
		selectionLimit: Math.max(1, Math.min(room, MAX_ATTACHMENTS)),
		orderedSelection: true,
		quality: 1,
		preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
	});
	if (result.canceled) return [];
	return Promise.all(result.assets.map((a, i) => toImage({
		uri: a.uri,
		name: a.fileName || `image-${i + 1}.${(a.mimeType ?? 'image/jpeg').split('/')[1].replace('jpeg', 'jpg')}`,
		mime: a.mimeType ?? '',
		width: a.width,
		height: a.height,
	})));
};

/** ファイルを選ぶ。やめたら空。画像なら写真と同じに扱う。 */
export const pickFiles = async (): Promise<DraftAttachment[]> => {
	const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, base64: false });
	if (result.canceled) return [];
	return Promise.all(result.assets.map(a => {
		// 読み込む前に断る (大きなファイルをメモリに載せない)
		if ((a.size ?? 0) > MAX_ATTACHMENT_BYTES) throw new Error(`${a.name} は大きすぎます (1 ファイル ${formatSize(MAX_ATTACHMENT_BYTES)} まで)`);
		const picked = { uri: a.uri, name: a.name, mime: a.mimeType ?? '' };
		// SVG など画像として直せないものは、ファイルのまま送る
		if (MODEL_IMAGE.test(picked.mime) || IMAGE_NAME.test(picked.name)) return toImage(picked).catch(() => toFile(picked, 'file'));
		return toFile(picked, 'file');
	}));
};
