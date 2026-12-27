/**
 * A cloud session's .division documents (workflow, market research, specification, design): the client for
 * GET/POST /api/cloud-sessions/:id/documents… and the source the document screens use.
 * Supabase (JWT) is faked and fetch is replaced per test, like the other divisionCloud tests.
 */

jest.mock('../divisionAuth', () => ({
	getDivisionSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
	getDivisionAccessToken: jest.fn(async () => 'jwt-token'),
}));
jest.mock('../../state/AppContext', () => ({ useApp: () => ({}) }));

import { cloudMediaOf, fetchCloudMedia, getCloudDocument, listCloudDocuments, saveCloudDocument } from '../divisionCloud';
import { cloudDocumentSource } from '../documentSource';
import { documentKindOf, documentTitle, groupDocuments } from '../divisionDocs';
import type { DivisionSession } from '../divisionAuth';

const BASE = 'https://api.division.he-ro.io/api/cloud-sessions';
const auth = { userId: 'u1' } as unknown as DivisionSession;

type Call = { url: string; init: RequestInit };
const respond = (status: number, body: unknown) => {
	const calls: Call[] = [];
	(globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return { ok: status < 400, status, json: async () => body } as Response;
	});
	return calls;
};

describe('cloud documents', () => {
	it('lists the sandbox documents, workflow first', async () => {
		const calls = respond(200, {
			documents: [
				{ path: '.division/workflow.json', name: 'workflow.json', kind: 'workflow', size: 10, mtime: 5 },
				{ path: '.division/market-research.md', name: 'market-research.md', kind: 'market-research', size: 3, mtime: 6 },
				// 旧名の "paper" はマーケットリサーチとして扱う
				{ path: 'Legacy/.division/paper.md', name: 'paper.md', kind: 'paper', size: 2, mtime: 4 },
				{ path: '.division/odd.md', kind: 'mystery' },
				{ nope: true },
			],
			revision: 42,
		});
		const res = await listCloudDocuments(auth, 's 1');
		expect(calls[0].url).toBe(`${BASE}/s%201/documents`);
		expect(res.revision).toBe(42);
		expect(res.documents.map(d => [d.path, d.kind, d.name])).toEqual([
			['.division/workflow.json', 'workflow', 'workflow.json'],
			['.division/market-research.md', 'market-research', 'market-research.md'],
			['Legacy/.division/paper.md', 'market-research', 'paper.md'],
			['.division/odd.md', 'output', 'odd.md'],
		]);
		expect(groupDocuments(res.documents).map(g => g.kind)).toEqual(['workflow', 'market-research', 'output']);
	});

	it('reads and saves one document with the mtime it was opened at', async () => {
		let calls = respond(200, { path: '.division/specification.md', content: '# 仕様', size: 8, mtime: 7 });
		const doc = await getCloudDocument(auth, 's1', '.division/specification.md');
		expect(calls[0].url).toBe(`${BASE}/s1/documents/content?path=.division%2Fspecification.md`);
		expect(doc).toEqual({ path: '.division/specification.md', content: '# 仕様', size: 8, mtime: 7 });

		calls = respond(200, { path: '.division/specification.md', content: '# 仕様 v2', size: 11, mtime: 9 });
		const saved = await saveCloudDocument(auth, 's1', '.division/specification.md', '# 仕様 v2', 7);
		expect(calls[0].init.method).toBe('POST');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ path: '.division/specification.md', content: '# 仕様 v2', baseMtime: 7 });
		expect(saved.mtime).toBe(9);

		calls = respond(200, {});
		await saveCloudDocument(auth, 's1', '.division/market-research.md', 'x');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ path: '.division/market-research.md', content: 'x' });
	});

	it('tells a conflict (the agent wrote it since) from other errors, with the server message for document errors', async () => {
		const source = cloudDocumentSource(auth, 's1', 3);
		expect(source.where).toBe('クラウド');
		expect(source.revision).toBe(3);

		respond(409, { error: '書き換えました', code: 'document_changed' });
		const conflict = await source.save('.division/market-research.md', 'x', 1).catch(e => e);
		expect(source.isConflict(conflict)).toBe(true);

		respond(400, { error: '「終了」ノードを追加してください。', code: 'invalid_workflow' });
		const invalid = await source.save('.division/workflow.json', '{}', 1).catch(e => e);
		expect(source.isConflict(invalid)).toBe(false);
		expect(source.errorText(invalid)).toBe('「終了」ノードを追加してください。');

		respond(409, { error: 'Session is running' });
		expect(source.isConflict(await source.save('.division/market-research.md', 'x').catch(e => e))).toBe(false);
	});

	it('reads a screenshot or recording chunk by chunk', async () => {
		const bytes = Buffer.from(Array.from({ length: 10 }, (_, i) => i * 25));
		const urls: string[] = [];
		(globalThis as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
			urls.push(url);
			const i = Number(url.split('chunk=')[1]);
			return { ok: true, status: 200, json: async () => ({ chunks: 2, chunk: i, data: bytes.subarray(i * 6, (i + 1) * 6).toString('base64') }) };
		});
		expect(Buffer.from(await fetchCloudMedia(auth, 's1', 'm/1'), 'base64')).toEqual(bytes);
		expect(urls).toEqual([`${BASE}/s1/media/m%2F1?chunk=0`, `${BASE}/s1/media/m%2F1?chunk=1`]);

		// 中身はページに埋め込むので、base64 でないものは受け付けない
		respond(200, { chunks: 1, data: '"</script>' });
		await expect(fetchCloudMedia(auth, 's1', 'm1')).rejects.toThrow('画像・動画を読めませんでした。');
	});

	it('shows only image and video types', () => {
		expect(cloudMediaOf({ media: [
			{ id: 'a', mime: 'image/png', name: 'a.png', size: 3, width: 2, height: 1, caption: '完成' },
			{ id: 'b', mime: 'image/svg+xml' }, { id: 'c', mime: 'text/html' }, { mime: 'image/png' }, null,
			{ id: 'd', mime: 'video/mp4', kind: 'image' },
		] }).map(m => [m.id, m.kind, m.name])).toEqual([['a', 'image', 'a.png'], ['d', 'video', 'd']]);
		expect(cloudMediaOf({})).toEqual([]);
	});

	it('names the workflow document', () => {
		expect(documentKindOf('.division/workflow.json')).toBe('workflow');
		expect(documentTitle({ kind: 'workflow', name: 'workflow.json' })).toBe('ワークフロー');
	});
});
