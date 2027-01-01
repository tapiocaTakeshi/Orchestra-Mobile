/**
 * 会話の上にいつも出しておくタスク一覧の中身。いまの計画と進み具合。
 * デスクトップ (Orchestra) の common/taskList.ts と同じ規則で、クラウドのイベントから読み取る。
 * PC のチャットの分は、PC が読み取ったものを受け取る (ChatState.tasks)。
 */

import { CloudSessionEvent, PlanTaskState } from './divisionCloud';

export type TaskItem = {
	title: string;
	state: PlanTaskState;
	/** 役割のスラッグ (例: coder) */
	role?: string;
	/** 役割の表示名 (例: 実装) */
	roleName?: string;
	model?: string;
};
/** division: チームの計画。agent: 作業しているエージェント自身のチェックリスト (update_plan)。 */
export type TaskGroup = { kind: 'division' | 'agent'; items: TaskItem[] };

const STATES: readonly unknown[] = ['pending', 'running', 'done', 'failed', 'interrupted'];

/** ローカルの Division の役割の名前 (PC からはスラッグだけが届く)。 */
const ROLE_NAMES: Record<string, string> = {
	leader: 'リーダー', searcher: '検索', researcher: 'リサーチ', writer: '文書', designer: 'デザイン', coder: '実装', reviewer: 'レビュー',
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const records = (v: unknown): Record<string, unknown>[] =>
	(Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));

export const taskProgress = (items: readonly TaskItem[]) => ({
	done: items.filter(i => i.state === 'done').length,
	failed: items.filter(i => i.state === 'failed').length,
	total: items.length,
	current: items.find(i => i.state === 'running') ?? null,
});

/** いまのタスク (無ければ次のタスク) の 1 つ前から size 件。狭い場所に出すときに使う。 */
export const taskWindow = (items: readonly TaskItem[], size: number): TaskItem[] => {
	const running = items.findIndex(i => i.state === 'running');
	const next = running >= 0 ? running : items.findIndex(i => i.state !== 'done');
	const start = Math.max(0, Math.min((next < 0 ? items.length : next) - 1, items.length - size));
	return items.slice(start, start + size);
};

/** クラウドのセッションのいちばん新しい計画。Division のタスクの途中なら、そのエージェントのチェックリストが 2 つ目に来る。 */
export const cloudTaskGroups = (events: readonly CloudSessionEvent[], active: boolean): TaskGroup[] => {
	let division: { tasks: Record<string, unknown>[]; states: Map<unknown, PlanTaskState> } | null = null;
	let agent: unknown = null;
	for (const { type, data } of events) {
		if (type === 'plan') {
			division = { tasks: records(data.tasks), states: new Map() };
			agent = null;
		} else if (type === 'task' && division) {
			division.states.set(data.index, data.status === 'done' ? 'done' : data.status === 'failed' ? 'failed' : active ? 'running' : 'interrupted');
			// チェックリストは前のタスクのもの
			agent = null;
		} else if (type === 'tool' && data.name === 'update_plan' && data.ok !== false && Array.isArray(data.plan)) {
			agent = data.plan;
		}
	}
	const groups: TaskGroup[] = [];
	if (division?.tasks.length) {
		const { tasks, states } = division;
		groups.push({
			kind: 'division',
			items: tasks.map((t, i): TaskItem => ({
				title: str(t.title) || str(t.roleName) || str(t.role) || '(題名なし)',
				state: states.get(typeof t.index === 'number' ? t.index : i) ?? 'pending',
				roleName: str(t.roleName) || str(t.role),
				...(str(t.model) ? { model: str(t.model) } : {}),
			})),
		});
	}
	const steps = records(agent).filter(s => str(s.step)).map((s): TaskItem => ({
		title: str(s.step),
		state: s.status === 'completed' ? 'done' : s.status !== 'in_progress' ? 'pending' : active ? 'running' : 'interrupted',
	}));
	if (steps.length) groups.push({ kind: 'agent', items: steps });
	return groups;
};

/** PC から届いた一覧。古い IDE は送らない (空)。 */
export const toTaskGroups = (raw: unknown): TaskGroup[] => records(raw).flatMap((g): TaskGroup[] => {
	const items = records(g.items).filter(i => str(i.title)).map((i): TaskItem => {
		const roleName = str(i.roleName) || (ROLE_NAMES[str(i.role)] ?? str(i.role));
		return {
			title: str(i.title),
			state: STATES.includes(i.state) ? i.state as PlanTaskState : 'pending',
			...(roleName ? { roleName } : {}),
			...(str(i.model) ? { model: str(i.model) } : {}),
		};
	});
	return items.length ? [{ kind: g.kind === 'division' ? 'division' : 'agent', items }] : [];
});
