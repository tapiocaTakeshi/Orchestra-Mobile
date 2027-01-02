/**
 * 指示に添付する画像・ファイル・長い貼り付け。
 *
 * 長い貼り付け (CI のログなど) は、Claude Code のように本文から外してテキストファイルの添付にする。
 * 送るときはサーバーに少しずつアップロードし (POST /api/cloud-sessions/:id/attachments)、返ってきた id を指示に付ける。
 * サーバーはファイルをサンドボックスに置き、エージェントにはその場所を伝える (画像はモデルにそのまま見せる)。
 */

/** サーバーの MAX_ATTACHMENTS / MAX_ATTACHMENT_BYTES と同じ */
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
/** 1 回に送る大きさ。サーバーの MEDIA_CHUNK_BYTES と同じ (3 の倍数なので、base64 のまま切れる) */
export const UPLOAD_CHUNK_BYTES = 3 * 700 * 1024;
const UPLOAD_CHUNK_CHARS = (UPLOAD_CHUNK_BYTES / 3) * 4;

/** 一度にこれ以上入力されたら、貼り付けとみなしてファイルにする */
export const PASTE_MIN_CHARS = 4_000;
export const PASTE_MIN_LINES = 80;

/** 添付だけで本文が無いときに送る指示 */
export const ATTACHMENT_ONLY_PROMPT = '添付したファイルを確認してください。';

export type DraftAttachment = {
	/** 入力欄の中で見分けるキー */
	key: string;
	kind: 'image' | 'file' | 'paste';
	name: string;
	/** バイト数 */
	size: number;
	/** 中身。貼り付けは text、それ以外は base64 */
	text?: string;
	base64?: string;
	/** 画像の縮小表示に使う */
	previewUri?: string;
};

let nextKey = 0;
export const attachmentKey = (): string => `a${++nextKey}`;

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const bytesToBase64 = (bytes: Uint8Array): string => {
	const parts: string[] = [];
	let out = '';
	for (let i = 0; i < bytes.length; i += 3) {
		const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
		out += BASE64[n >> 18] + BASE64[(n >> 12) & 63]
			+ (i + 1 < bytes.length ? BASE64[(n >> 6) & 63] : '=')
			+ (i + 2 < bytes.length ? BASE64[n & 63] : '=');
		if (out.length > 32_768) { parts.push(out); out = ''; }
	}
	return parts.join('') + out;
};

/** base64 の中身のバイト数 */
export const base64Size = (base64: string): number =>
	(base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

const lineCount = (text: string): number => text.split('\n').length;

/**
 * 入力欄の変化が長い貼り付けなら、貼り付けた部分と、それを除いた本文に分ける。そうでなければ null。
 * 打った文字・変換・音声入力は一度にこれほど増えない。
 */
export const splitPaste = (before: string, after: string): { rest: string; pasted: string } | null => {
	if (after.length - before.length < 500) return null;
	let start = 0;
	while (start < before.length && before[start] === after[start]) start++;
	let end = 0;
	while (end < before.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	const pasted = after.slice(start, after.length - end);
	if (pasted.length < PASTE_MIN_CHARS && lineCount(pasted) < PASTE_MIN_LINES) return null;
	return { rest: after.slice(0, start) + after.slice(after.length - end), pasted };
};

/** 貼り付けをテキストファイルの添付にする。名前は 1 つ目が pasted-text.txt、次から番号を付ける。 */
export const pasteAttachment = (pasted: string, existing: readonly DraftAttachment[]): DraftAttachment => {
	const names = new Set(existing.map(a => a.name));
	let name = 'pasted-text.txt';
	for (let i = 2; names.has(name); i++) name = `pasted-text-${i}.txt`;
	return { key: attachmentKey(), kind: 'paste', name, size: utf8(pasted).length, text: pasted };
};

/** 足せる分だけ足す。足せなかった理由があれば issue に入れる。 */
export const addAttachments = (current: readonly DraftAttachment[], added: readonly DraftAttachment[]): { list: DraftAttachment[]; issue: string | null } => {
	const fits = added.filter(a => a.size > 0 && a.size <= MAX_ATTACHMENT_BYTES);
	const list = [...current, ...fits].slice(0, MAX_ATTACHMENTS);
	const issue = added.some(a => a.size > MAX_ATTACHMENT_BYTES) ? `1 ファイル ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB まで添付できます`
		: added.some(a => a.size <= 0) ? '空のファイルは添付できません'
			: current.length + fits.length > MAX_ATTACHMENTS ? `添付は ${MAX_ATTACHMENTS} 個までです` : null;
	return { list, issue };
};

export const formatSize = (bytes: number): string =>
	bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** 札に出す補足。貼り付けは行数、ほかは大きさ */
export const attachmentDetail = (a: DraftAttachment): string =>
	a.kind === 'paste' ? `${lineCount(a.text ?? '').toLocaleString('en-US')} 行` : formatSize(a.size);

/** アップロードする順の base64 */
export const uploadChunks = (a: DraftAttachment): string[] => {
	const base64 = a.base64 ?? bytesToBase64(utf8(a.text ?? ''));
	const chunks: string[] = [];
	for (let i = 0; i < base64.length; i += UPLOAD_CHUNK_CHARS) chunks.push(base64.slice(i, i + UPLOAD_CHUNK_CHARS));
	return chunks;
};
