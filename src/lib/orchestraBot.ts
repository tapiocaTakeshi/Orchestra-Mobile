/**
 * オーケストラボット (アプリ内アシスタント) のクライアント。Division API の POST /api/bot/chat を呼ぶ。
 *
 * 会話はサーバーに残らないので、毎回ここまでのやり取りを送る。ボットは調べて答えるだけで、エージェントの起動など
 * 費用や影響のある操作は「提案」(actions) として返す。実行するのは、ユーザーがボタンを押したときのこのアプリ。
 */

import { KanbanBoard } from '../api/types';
import { PageKey } from '../navigation';
import { DivisionSession } from './divisionAuth';
import {
	CloudSession,
	DIVISION_PROJECT_MODEL,
	DivisionCloudError,
	divisionApiRequest,
	launchSessions,
	sendCloudMessage,
	singleModelName,
	stopCloudSession,
} from './divisionCloud';

export const BOT_NAME = 'オーケストラボット';

/** サーバーは 1 回の答えに最大 150 秒かける。それより少し長く待つ。 */
const BOT_TIMEOUT_MS = 175_000;
/** サーバーの上限 (/api/bot/chat) */
export const MAX_BOT_INPUT = 8_000;
const MAX_KANBAN_CHARS = 12_000;
const MAX_SENT_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 40_000;

export type BotPage = 'projects' | 'kanban' | 'cloud' | 'social' | 'mcp' | 'cost';

export type BotAction =
	| { type: 'start_cloud_agent'; prompt: string; title?: string; projectId?: string; projectName?: string; repo?: { fullName: string; branch?: string } }
	| { type: 'send_cloud_message'; sessionId: string; sessionTitle: string; text: string }
	| { type: 'stop_cloud_agent'; sessionId: string; sessionTitle: string }
	| { type: 'open_cloud_agent'; sessionId: string; sessionTitle: string }
	| { type: 'open_page'; page: BotPage };

export type BotActionStatus = 'running' | 'done' | 'failed';

/** 提案のボタンと、押したあとの状態。 */
export type BotActionItem = {
	action: BotAction;
	status?: BotActionStatus;
	error?: string;
	/** 起動したセッション。「開く」で移る */
	sessionId?: string;
};

export type BotMessage = {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	actions?: BotActionItem[];
	modelLabel?: string;
	/** 答えを受け取れなかったときの案内。会話の続きとしては送らない */
	failed?: boolean;
};

export type BotAnswer = { reply: string; actions: BotAction[]; modelLabel: string };

/** ボットのページの名前と、このアプリでの画面。 */
export const BOT_PAGES: Record<BotPage, { key: PageKey; label: string }> = {
	projects: { key: 'projects', label: 'プロジェクト' },
	kanban: { key: 'kanban', label: 'カンバン' },
	cloud: { key: 'cloud', label: 'クラウド' },
	social: { key: 'social', label: 'ソーシャル' },
	mcp: { key: 'mcp', label: 'MCP サーバー' },
	cost: { key: 'tuning', label: 'コスト' },
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);

/** 知らない種類や、必要な値の欠けた提案は null (ボタンを出さない)。 */
export const toBotAction = (raw: unknown): BotAction | null => {
	const a = record(raw);
	if (!a) return null;
	const sessionId = str(a.sessionId);
	const sessionTitle = str(a.sessionTitle) || 'クラウドエージェント';
	switch (a.type) {
		case 'start_cloud_agent': {
			const prompt = str(a.prompt);
			if (!prompt) return null;
			const repo = record(a.repo);
			const fullName = str(repo?.fullName);
			const branch = str(repo?.branch);
			return {
				type: 'start_cloud_agent',
				prompt,
				...(str(a.title) ? { title: str(a.title) } : {}),
				...(str(a.projectId) ? { projectId: str(a.projectId), projectName: str(a.projectName) || 'Division のプロジェクト' } : {}),
				...(fullName ? { repo: { fullName, ...(branch ? { branch } : {}) } } : {}),
			};
		}
		case 'send_cloud_message':
			return sessionId && str(a.text) ? { type: 'send_cloud_message', sessionId, sessionTitle, text: str(a.text) } : null;
		case 'stop_cloud_agent':
		case 'open_cloud_agent':
			return sessionId ? { type: a.type, sessionId, sessionTitle } : null;
		case 'open_page': {
			const page = str(a.page);
			return Object.prototype.hasOwnProperty.call(BOT_PAGES, page) ? { type: 'open_page', page: page as BotPage } : null;
		}
		default:
			return null;
	}
};

export const toBotAnswer = (raw: unknown): BotAnswer => {
	const r = record(raw);
	const reply = str(r?.reply);
	if (!r || !reply) throw new DivisionCloudError(502, 'ボットから答えが返りませんでした。もう一度送ってください。');
	return {
		reply,
		actions: (Array.isArray(r.actions) ? r.actions : []).map(toBotAction).filter((a): a is BotAction => !!a),
		modelLabel: str(r.modelLabel),
	};
};

const ACTION_RESULTS: Record<BotActionStatus, string> = { running: '実行中', done: '実行済み', failed: '失敗' };

/**
 * サーバーに送る会話。失敗の案内は除き、user と assistant が交互になるようまとめる。
 * ボタンを押したかどうかはボットからは見えないので、次のユーザーの発言の頭に添える。
 */
export const botRequestMessages = (messages: BotMessage[]): { role: 'user' | 'assistant'; content: string }[] => {
	const out: { role: 'user' | 'assistant'; content: string }[] = [];
	let note = '';
	for (const m of messages) {
		if (m.failed) continue;
		if (m.role === 'assistant') {
			if (out[out.length - 1]?.role !== 'user') continue;
			out.push({ role: 'assistant', content: m.content.slice(0, MAX_MESSAGE_CHARS) });
			note = (m.actions ?? [])
				.map(item => `- ${botActionLabel(item.action)}: ${item.status ? ACTION_RESULTS[item.status] : '押していない'}`)
				.join('\n');
			continue;
		}
		const content = `${note ? `[アプリからの情報: 前の返答のボタンの状態]\n${note}\n\n` : ''}${m.content}`;
		note = '';
		const last = out[out.length - 1];
		if (last?.role === 'user') last.content = `${last.content}\n\n${content}`.slice(-MAX_MESSAGE_CHARS);
		else out.push({ role: 'user', content: content.slice(0, MAX_MESSAGE_CHARS) });
	}
	const recent = out.slice(-MAX_SENT_MESSAGES);
	return recent[0]?.role === 'assistant' ? recent.slice(1) : recent;
};

const PRIORITY_NOTES: Record<string, string> = { urgent: '最優先', high: '高', low: '低' };

/** カンバンの要約。ボードは PC のワークスペースにあり、サーバーからは読めないので一緒に送る。 */
export const kanbanOutline = (board: KanbanBoard, runningTaskId?: string | null): string => {
	const lines = [`ボード: ${board.title || '(無題)'}`];
	for (const column of board.columns) {
		const tasks = board.tasks.filter(t => t.columnId === column.id);
		lines.push(`## ${column.title} (${tasks.length})`);
		for (const task of tasks) {
			const done = task.checklist.filter(c => c.done).length;
			const notes = [
				PRIORITY_NOTES[task.priority] ? `優先度: ${PRIORITY_NOTES[task.priority]}` : '',
				task.dueDate ? `期限: ${task.dueDate}` : '',
				task.assignee ? `担当: ${task.assignee}` : '',
				task.checklist.length ? `チェック ${done}/${task.checklist.length}` : '',
				task.id === runningTaskId ? 'エージェントが実行中' : '',
			].filter(Boolean);
			lines.push(`- ${task.title}${notes.length ? ` (${notes.join('、')})` : ''}`);
		}
	}
	const text = lines.join('\n');
	return text.length > MAX_KANBAN_CHARS ? `${text.slice(0, MAX_KANBAN_CHARS - 20)}\n…(以下省略)` : text;
};

export type BotAppContext = { workspaceName?: string; kanban?: string };

/** model は設定で選んだもの ('provider/model')。空ならサーバーの既定に任せる。 */
export const askBot = async (session: DivisionSession, messages: BotMessage[], model: string, context: BotAppContext = {}): Promise<BotAnswer> =>
	toBotAnswer(await divisionApiRequest<unknown>(session, '/api/bot/chat', {
		method: 'POST',
		timeoutMs: BOT_TIMEOUT_MS,
		body: {
			messages: botRequestMessages(messages),
			...(model ? { model } : {}),
			context: {
				client: 'mobile',
				...(context.workspaceName ? { workspaceName: context.workspaceName.slice(0, 200) } : {}),
				...(context.kanban ? { kanban: context.kanban } : {}),
			},
		},
	}));

/** ボットのエラー。共通の文言はクラウドエージェント向けなので、食い違うものだけ言い直す。 */
export const botErrorText = (e: unknown): string => {
	if (!(e instanceof DivisionCloudError)) return e instanceof Error ? e.message : String(e);
	if (e.code === 'model_unavailable') return e.message;
	switch (e.status) {
		case 0: return e.message === 'timeout' ? '時間内に答えが返りませんでした。もう一度送ってください。' : e.userMessage;
		case 403: return `いまのプランでは${BOT_NAME}を使えません。`;
		case 404: return `この Division サーバーは${BOT_NAME}にまだ対応していません。`;
		case 409:
		case 429:
		case 502: return e.message;
		default: return e.userMessage;
	}
};

/** ボタンの文言。 */
export const botActionLabel = (action: BotAction): string => {
	switch (action.type) {
		case 'start_cloud_agent': return 'クラウドエージェントを起動';
		case 'send_cloud_message': return `「${action.sessionTitle}」に送信`;
		case 'stop_cloud_agent': return `「${action.sessionTitle}」を停止`;
		case 'open_cloud_agent': return `「${action.sessionTitle}」を開く`;
		case 'open_page': return `${BOT_PAGES[action.page].label}を開く`;
	}
};

/** 押す前に確かめられるよう、実際に送る内容を見せる。画面を開くだけのものは無し。 */
export const botActionDetail = (action: BotAction): { text: string; notes: string[] } | null => {
	switch (action.type) {
		case 'start_cloud_agent':
			return {
				text: action.prompt,
				notes: [
					action.repo ? `${action.repo.fullName}${action.repo.branch ? ` (${action.repo.branch})` : ''}` : '空のフォルダで開始',
					action.projectId ? `Division Project · ${action.projectName ?? ''}` : '既定のモデル',
				],
			};
		case 'send_cloud_message': return { text: action.text, notes: [] };
		default: return null;
	}
};

/** 画面を移るだけの提案 (実行の状態を持たない)。 */
export const isOpenAction = (action: BotAction): action is Extract<BotAction, { type: 'open_cloud_agent' | 'open_page' }> =>
	action.type === 'open_cloud_agent' || action.type === 'open_page';

/**
 * 提案を実行する。ユーザーがボタンを押したときだけ呼ぶ。
 * 起動は clone などで数分かかるので、作成できた時点で onCreated を呼ぶ (その後に失敗したら投げる)。
 */
export const runBotAction = async (
	session: DivisionSession,
	action: Exclude<BotAction, { type: 'open_cloud_agent' | 'open_page' }>,
	onCreated: (session: CloudSession) => void,
): Promise<void> => {
	switch (action.type) {
		case 'start_cloud_agent': {
			const [result] = await launchSessions(session, {
				prompt: action.prompt,
				count: 1,
				title: action.title,
				repos: action.repo ? [action.repo] : [],
				...(action.projectId ? { model: DIVISION_PROJECT_MODEL, projectId: action.projectId, approvalMode: true } : {}),
				onCreated,
			});
			if (result?.error) throw new Error(result.error);
			return;
		}
		case 'send_cloud_message': await sendCloudMessage(session, action.sessionId, action.text); return;
		case 'stop_cloud_agent': await stopCloudSession(session, action.sessionId); return;
	}
};

/** 設定で選んだモデルの短い名前。 */
export const botModelLabel = (model: string): string => (model ? singleModelName(model) : '自動');
