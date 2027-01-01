import { BotMessage, botErrorText, botRequestMessages, kanbanOutline, toBotAction, toBotAnswer } from '../orchestraBot';
import { DivisionCloudError } from '../divisionCloud';
import { KanbanBoard } from '../../api/types';

const user = (content: string): BotMessage => ({ id: content, role: 'user', content });
const bot = (content: string, rest: Partial<BotMessage> = {}): BotMessage => ({ id: content, role: 'assistant', content, ...rest });

it('知らない提案や、値の欠けた提案は捨てる', () => {
	expect(toBotAction({ type: 'start_cloud_agent', prompt: ' ' })).toBeNull();
	expect(toBotAction({ type: 'delete_everything' })).toBeNull();
	expect(toBotAction({ type: 'open_page', page: 'constructor' })).toBeNull();
	expect(toBotAction({ type: 'stop_cloud_agent', sessionId: 's1' })).toEqual({ type: 'stop_cloud_agent', sessionId: 's1', sessionTitle: 'クラウドエージェント' });
	expect(toBotAnswer({ reply: 'はい', actions: [null, { type: 'open_page', page: 'kanban' }], modelLabel: 'M' }))
		.toEqual({ reply: 'はい', actions: [{ type: 'open_page', page: 'kanban' }], modelLabel: 'M' });
	expect(() => toBotAnswer({ reply: '' })).toThrow(DivisionCloudError);
});

it('送る会話は user と assistant が交互で、失敗を除き、ボタンの状態を添える', () => {
	const sent = botRequestMessages([
		user('A'), bot('エラー', { failed: true }), user('B'),
		bot('どうぞ', { actions: [{ action: { type: 'stop_cloud_agent', sessionId: 's', sessionTitle: 'X' }, status: 'done' }] }),
		user('C'),
	]);
	expect(sent.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
	expect(sent[0].content).toBe('A\n\nB');
	expect(sent[2].content).toContain('「X」を停止: 実行済み');
	expect(sent[2].content.endsWith('C')).toBe(true);
});

it('カンバンの要約', () => {
	const board = {
		title: '開発', columns: [{ id: 'c', title: '進行中' }],
		tasks: [{ id: 't', columnId: 'c', title: 'ログイン', priority: 'urgent', checklist: [{ id: '1', text: 'a', done: true }] }],
	} as unknown as KanbanBoard;
	expect(kanbanOutline(board, 't')).toBe('ボード: 開発\n## 進行中 (1)\n- ログイン (優先度: 最優先、チェック 1/1、エージェントが実行中)');
});

it('サーバーが未対応なら、そう伝える', () => {
	expect(botErrorText(new DivisionCloudError(404, 'Not found'))).toContain('まだ対応していません');
});
