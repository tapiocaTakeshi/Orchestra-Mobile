import { ChatMessage } from '../../api/types';
import { CloudSessionEvent } from '../divisionCloud';
import { cloudWorkEntries, remoteChatItems, workSummary } from '../workLog';

let seq = 0;
const ev = (type: string, data: Record<string, unknown>): CloudSessionEvent => ({ seq: ++seq, type, data, createdAt: '' } as CloudSessionEvent);
const call = ev('assistant', { text: 'テストを流します。', toolCall: { name: 'run_command', args: { command: 'npm test' } } });
const result = ev('tool', { name: 'run_command', args: { command: 'npm test' }, ok: false, output: '1 failed', durationMs: 1200 });

describe('クラウドの作業', () => {
	it('頼んだツールの結果がまだなら実行中。結果が来たら置き換わり、次を考えている', () => {
		const waiting = cloudWorkEntries([call], true);
		expect(waiting.map(e => e.kind)).toEqual(['thought', 'tool']);
		expect(waiting[1]).toMatchObject({ name: 'run_command', arg: 'npm test', running: true });
		expect(workSummary(waiting, true, null)).toEqual({ label: '作業中', detail: 'run_command npm test', failed: 0 });
		const done = cloudWorkEntries([call, result], true);
		expect(done).toHaveLength(2);
		expect(workSummary(done, true, null)).toEqual({ label: '思考中', detail: 'テストを流します。', failed: 1 });
	});

	it('終わったまとまりは、時間とツールの回数にする。止まったものに実行中を残さない', () => {
		expect(workSummary(cloudWorkEntries([call, result, call, result], false), false, 130_000)).toEqual({ label: '2 分 10 秒 作業', detail: 'ツール 2 回', failed: 2 });
		expect(workSummary(cloudWorkEntries([result], false), false, null)).toEqual({ label: 'run_command', detail: 'npm test', failed: 1 });
		expect(cloudWorkEntries([call], false).map(e => e.kind)).toEqual(['thought']);
	});
});

describe('PC のチャット', () => {
	const kinds = (messages: ChatMessage[], running = false) =>
		remoteChatItems(messages, running).map(i => (i.kind === 'message' ? i.message.role : i.entries.map(e => e.kind).join('+')));

	it('ツールと、その前のひとこと・思考を 1 つにまとめ、答えは会話に残す', () => {
		expect(kinds([
			{ role: 'user', text: '直して' },
			{ role: 'checkpoint', text: '' },
			{ role: 'assistant', text: 'まず読みます', reasoning: '原因は…' },
			{ role: 'tool', text: '中身', toolName: 'read_file' },
			{ role: 'tool', text: 'ok', toolName: 'edit_file' },
			{ role: 'assistant', text: '直しました', reasoning: '終わり' },
		])).toEqual(['user', 'thought+thought+tool+tool+thought', 'assistant']);
	});

	it('長い文やコードは途中でも会話に残す', () => {
		const tool: ChatMessage = { role: 'tool', text: '', toolName: 't' };
		expect(kinds([{ role: 'assistant', text: 'あ'.repeat(700) }, tool])).toEqual(['assistant', 'tool']);
		expect(kinds([{ role: 'assistant', text: '```ts\na\n```' }, tool])).toEqual(['assistant', 'tool']);
	});

	it('最後のツールが実行中かを見分ける', () => {
		const messages: ChatMessage[] = [{ role: 'tool', text: '実行中…', toolName: 'run_command' }];
		const entry = (running: boolean) => { const i = remoteChatItems(messages, running)[0]; return i.kind === 'work' ? i.entries[0] : null; };
		expect(entry(true)).toMatchObject({ running: true, output: '' });
		expect(entry(false)).toMatchObject({ running: false });
	});
});
