/**
 * エージェントの途中の作業 (思考とツールの実行) を、会話に出す 1 行と、押したときのシートの中身にする。
 * 答えは会話にそのまま出し、途中の作業は 1 行にまとめる。クラウドと PC のチャットで同じ形に揃える。
 */

import { ChatMessage } from '../api/types';
import { CloudSessionEvent, outputPreview, searchedSitesOf, toolCallParts } from './divisionCloud';
import { durationText, oneLine } from './format';

export type WorkEntry =
	| { kind: 'thought'; key: string; text: string; sites: string[] }
	| { kind: 'tool'; key: string; name: string; arg: string; output: string; ok: boolean; running: boolean; durationMs?: number };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** live: いま動いているまとまり。最後に頼んだツールの結果がまだなら、実行中として足す。 */
export const cloudWorkEntries = (events: readonly CloudSessionEvent[], live: boolean): WorkEntry[] => {
	const entries: WorkEntry[] = [];
	events.forEach((event, i) => {
		const { data } = event;
		const key = String(event.seq);
		if (event.type === 'tool') {
			entries.push({
				kind: 'tool', key, ...toolCallParts(str(data.name), data.args, 200), output: str(data.output), ok: data.ok !== false, running: false,
				...(typeof data.durationMs === 'number' ? { durationMs: data.durationMs } : {}),
			});
			return;
		}
		const sites = searchedSitesOf(data);
		if (str(data.text).trim() || sites.length) entries.push({ kind: 'thought', key, text: str(data.text).trim(), sites });
		const call = data.toolCall as { name?: unknown; args?: unknown } | undefined;
		if (live && i === events.length - 1 && call) {
			entries.push({ kind: 'tool', key: `${key}-call`, ...toolCallParts(str(call.name), call.args, 200), output: '', ok: true, running: true });
		}
	});
	return entries;
};

export type WorkSummary = { label: string; detail: string; failed: number };

/** 会話に出す 1 行。例: 「作業中」+ いまのツール、終わったら「2 分 10 秒 作業」+「ツール 12 回」。 */
export const workSummary = (entries: readonly WorkEntry[], live: boolean, ms: number | null): WorkSummary => {
	const tools = entries.filter((e): e is Extract<WorkEntry, { kind: 'tool' }> => e.kind === 'tool');
	const thought = [...entries].reverse().find((e): e is Extract<WorkEntry, { kind: 'thought' }> => e.kind === 'thought' && !!e.text);
	const lastTool = tools[tools.length - 1];
	const toolLine = lastTool ? oneLine(`${lastTool.name} ${lastTool.arg}`, 80) : '';
	const thoughtLine = thought ? oneLine(thought.text.replace(/[#*`>]/g, ''), 80) : '';
	const failed = tools.filter(t => !t.ok).length;
	if (live) {
		const working = !!lastTool?.running;
		return { label: working ? '作業中' : '思考中', detail: working ? toolLine : thoughtLine || toolLine, failed };
	}
	if (!tools.length) return { label: '思考', detail: thoughtLine, failed };
	const count = `ツール ${tools.length} 回`;
	const first = lastTool.output ? outputPreview(lastTool.output, 60).first : '';
	if (ms !== null && ms >= 1000) return { label: `${durationText(ms)} 作業`, detail: tools.length === 1 ? toolLine : count, failed };
	return tools.length === 1
		? { label: lastTool.name, detail: lastTool.arg || first, failed }
		: { label: '作業', detail: count, failed };
};

/** まとまりにかかった時間。時刻が読めなければ null。 */
export const workDuration = (since: string, events: readonly CloudSessionEvent[]): number | null => {
	const from = Date.parse(since);
	const to = Date.parse(events[events.length - 1]?.createdAt ?? '');
	return Number.isFinite(from) && Number.isFinite(to) && to >= from ? to - from : null;
};

export type RemoteChatItem =
	| { kind: 'message'; key: string; message: ChatMessage }
	| { kind: 'work'; key: string; entries: WorkEntry[] };

/** PC が、結果のまだないツールに入れる文 */
const RUNNING_TEXT = '実行中…';
const MAX_THOUGHT_CHARS = 600;

/** PC のチャット。続けて実行したツールと、その前に書いた文・思考を 1 つにまとめる。 */
export const remoteChatItems = (messages: readonly ChatMessage[], running: boolean): RemoteChatItem[] => {
	const shown = messages.filter(m => m.role !== 'checkpoint');
	const items: RemoteChatItem[] = [];
	const add = (entry: WorkEntry) => {
		const last = items[items.length - 1];
		if (last?.kind === 'work') last.entries.push(entry);
		else items.push({ kind: 'work', key: entry.key, entries: [entry] });
	};
	shown.forEach((message, i) => {
		const key = String(i);
		if (message.role === 'tool') {
			const isRunning = running && i === shown.length - 1 && message.text === RUNNING_TEXT;
			add({ kind: 'tool', key, name: message.toolName || 'ツール', arg: '', output: isRunning ? '' : message.text, ok: true, running: isRunning });
			return;
		}
		if (message.role === 'assistant') {
			if (message.reasoning?.trim()) add({ kind: 'thought', key: `${key}-r`, text: message.reasoning.trim(), sites: [] });
			if (!message.text.trim()) return;
			// 長い文や図・コードは途中のひとことではなく成果なので、会話に残す
			if (shown[i + 1]?.role === 'tool' && message.text.length <= MAX_THOUGHT_CHARS && !message.text.includes('```')) {
				add({ kind: 'thought', key, text: message.text.trim(), sites: [] });
				return;
			}
		}
		items.push({ kind: 'message', key, message });
	});
	return items;
};
