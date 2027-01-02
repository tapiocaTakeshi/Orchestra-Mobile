/**
 * jest (node 環境) 用の、写真・ファイルを選ぶ Expo モジュールのスタブ。
 * 本物は ESM とネイティブの実装なので読めない。選ぶ画面を開いてもやめた扱いにする。
 */

export const launchImageLibraryAsync = async () => ({ canceled: true, assets: null });
export const getDocumentAsync = async () => ({ canceled: true, assets: null });
export const UIImagePickerPreferredAssetRepresentationMode = { Compatible: 'compatible' };
export const ImageManipulator = {};
export const SaveFormat = { JPEG: 'jpeg' };
export class File {}
