import {
	addAttachments, attachmentDetail, base64Size, bytesToBase64, DraftAttachment, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS,
	pasteAttachment, splitPaste, UPLOAD_CHUNK_BYTES, uploadChunks,
} from '../attachments';
import { cloudAttachmentsOf } from '../divisionCloud';

const file = (over: Partial<DraftAttachment> = {}): DraftAttachment => ({ key: 'k', kind: 'file', name: 'a.bin', size: 3, base64: 'QUJD', ...over });

describe('長い貼り付け', () => {
	const log = Array.from({ length: 200 }, (_, i) => `2027-01-02T13:33:25Z step ${i}`).join('\n');

	it('本文の途中に貼っても、貼った部分だけを取り出して本文を残す', () => {
		expect(splitPaste('これを直して\n\nよろしく', `これを直して\n${log}\nよろしく`)).toEqual({ rest: 'これを直して\n\nよろしく', pasted: log });
		expect(splitPaste('', log)).toEqual({ rest: '', pasted: log });
	});

	it('打った文字・短い貼り付け・削除はそのまま', () => {
		expect(splitPaste('a', 'ab')).toBeNull();
		expect(splitPaste('', 'x'.repeat(3_999))).toBeNull();
		expect(splitPaste(log, '')).toBeNull();
		// 長い本文の続きを打っても、もう一度たたまない
		expect(splitPaste('x'.repeat(10_000), `${'x'.repeat(10_000)}y`)).toBeNull();
	});

	it('名前が重ならないテキストファイルになる', () => {
		const first = pasteAttachment(log, []);
		const second = pasteAttachment('あ', [first]);
		expect([first.name, second.name]).toEqual(['pasted-text.txt', 'pasted-text-2.txt']);
		expect(attachmentDetail(first)).toBe('200 行');
		expect(second.size).toBe(3);
	});
});

describe('アップロード', () => {
	it('base64 は Buffer と同じになる (端数のバイトも)', () => {
		for (const n of [0, 1, 2, 3, 4, 50_000]) {
			const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);
			const base64 = bytesToBase64(bytes);
			expect(base64).toBe(Buffer.from(bytes).toString('base64'));
			expect(base64Size(base64)).toBe(n);
		}
	});

	it('サーバーの一切れの大きさで切り、つなぐと元に戻る', () => {
		const content = Buffer.alloc(UPLOAD_CHUNK_BYTES * 2 + 10, 'abcde');
		const chunks = uploadChunks(file({ base64: content.toString('base64') })).map(c => Buffer.from(c, 'base64'));
		expect(chunks.map(c => c.length)).toEqual([UPLOAD_CHUNK_BYTES, UPLOAD_CHUNK_BYTES, 10]);
		expect(Buffer.concat(chunks).equals(content)).toBe(true);
		expect(Buffer.from(uploadChunks(pasteAttachment('ログ', []))[0], 'base64').toString('utf8')).toBe('ログ');
	});
});

it('個数・大きさの上限を超えた分は足さず、理由を返す', () => {
	const many = Array.from({ length: MAX_ATTACHMENTS + 1 }, () => file());
	expect(addAttachments([], many)).toMatchObject({ list: { length: MAX_ATTACHMENTS }, issue: expect.stringContaining('10 個まで') });
	expect(addAttachments([], [file({ size: MAX_ATTACHMENT_BYTES + 1 }), file()])).toMatchObject({ list: { length: 1 }, issue: expect.stringContaining('20 MB') });
	expect(addAttachments([], [file()]).issue).toBeNull();
});

it('会話の添付は、表示できる画像とそれ以外のファイルに分ける', () => {
	expect(cloudAttachmentsOf({ attachments: [
		{ id: '1', name: 'shot.png', mime: 'image/png', size: 5 },
		{ id: '2', name: 'log.txt', mime: 'text/plain', size: 9, lines: 3 },
		{ name: 'no id' }, null,
	] })).toMatchObject({ media: [{ id: '1', kind: 'image' }], files: [{ id: '2', name: 'log.txt', lines: 3 }] });
	expect(cloudAttachmentsOf(undefined)).toEqual({ media: [], files: [] });
});
