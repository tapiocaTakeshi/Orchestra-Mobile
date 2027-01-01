import { CloudSessionEvent } from '../divisionCloud';
import { cloudTaskGroups, TaskItem, taskWindow, toTaskGroups } from '../taskList';

let seq = 0;
const ev = (type: string, data: Record<string, unknown> = {}): CloudSessionEvent => ({ seq: ++seq, type, data, createdAt: '' } as CloudSessionEvent);
const plan = ev('plan', { tasks: [{ index: 0, role: 'designer', roleName: 'デザイン', title: '画面' }, { index: 1, role: 'coder', roleName: '実装', title: '実装する' }] });
const steps = (...s: [string, string][]) => ev('tool', { name: 'update_plan', ok: true, plan: s.map(([step, status]) => ({ step, status })) });
const states = (items: TaskItem[]) => items.map(i => i.state);

describe('cloudTaskGroups', () => {
	it('計画の進み具合と、いまのタスクのチェックリストを出す', () => {
		const events = [plan, ev('task', { index: 0, status: 'start' }), steps(['古い手順', 'completed']), ev('task', { index: 0, status: 'done' }), ev('task', { index: 1, status: 'start' })];
		// 前のタスクの手順は残さない
		expect(cloudTaskGroups(events, true).map(g => g.kind)).toEqual(['division']);
		const [division, agent] = cloudTaskGroups([...events, steps(['調べる', 'completed'], ['書く', 'in_progress'], ['試す', 'pending'])], true);
		expect(states(division.items)).toEqual(['done', 'running']);
		expect(states(agent.items)).toEqual(['done', 'running', 'pending']);
	});

	it('止まったセッションの作業中は中断にする。新しい計画で前の進み具合を捨てる', () => {
		const events = [plan, ev('task', { index: 0, status: 'done' }), ev('task', { index: 1, status: 'start' })];
		expect(states(cloudTaskGroups(events, false)[0].items)).toEqual(['done', 'interrupted']);
		expect(states(cloudTaskGroups([...events, plan], true)[0].items)).toEqual(['pending', 'pending']);
	});

	it('計画が無い・失敗した update_plan は出さない', () => {
		expect(cloudTaskGroups([ev('user'), ev('tool', { name: 'update_plan', ok: false, plan: [{ step: 'x' }] })], true)).toEqual([]);
	});
});

it('toTaskGroups は PC のスラッグを役割名にし、壊れたものを捨てる', () => {
	expect(toTaskGroups([{ kind: 'division', items: [{ title: 'A', state: 'running', role: 'coder' }, { title: '' }, null, { title: 'B', state: '?' }] }, { kind: 'agent', items: [] }]))
		.toEqual([{ kind: 'division', items: [{ title: 'A', state: 'running', roleName: '実装' }, { title: 'B', state: 'pending' }] }]);
	expect(toTaskGroups(undefined)).toEqual([]);
});

it('taskWindow はいまのタスクの前後を返す', () => {
	const items = (...s: TaskItem['state'][]) => s.map((state, i): TaskItem => ({ title: String(i), state }));
	const titles = (list: TaskItem[]) => taskWindow(list, 3).map(i => i.title).join('');
	expect(titles(items('done', 'done', 'running', 'pending', 'pending'))).toBe('123');
	expect(titles(items('running', 'pending', 'pending', 'pending'))).toBe('012');
	expect(titles(items('done', 'done', 'done', 'running'))).toBe('123');
	expect(titles(items('done', 'running'))).toBe('01');
});
