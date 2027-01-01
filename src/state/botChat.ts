/**
 * オーケストラボットの会話と設定 (使うモデル)。
 *
 * 答えを待つあいだや起動の途中で別の画面へ移っても失われないよう、画面の外に 1 つだけ持つ。端末には AsyncStorage で
 * 保存し、別のアカウントに持ち越さないよう Division のユーザー ID も一緒に残す。
 */

import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { DivisionSession } from '../lib/divisionAuth';
import { cloudErrorText } from '../lib/divisionCloud';
import { BotActionItem, BotAppContext, BotMessage, askBot, botErrorText, isOpenAction, runBotAction, toBotAction } from '../lib/orchestraBot';

const MODEL_KEY = 'orchestra.botModel.v1';
const CHAT_KEY = 'orchestra.botChat.v1';
const MAX_SAVED_MESSAGES = 60;

export type BotChatState = {
	userId: string | null;
	/** 保存した会話と設定を読み終えたか */
	loaded: boolean;
	messages: BotMessage[];
	/** 答えを待っている */
	busy: boolean;
	/** 設定で選んだモデル ('provider/model')。空なら自動 */
	model: string;
};

const EMPTY: BotChatState = { userId: null, loaded: false, messages: [], busy: false, model: '' };

let state = EMPTY;
/** 会話を消した・アカウントが替わったあとに届いた答えを捨てるための番号 */
let epoch = 0;
let nextId = 0;
const listeners = new Set<() => void>();

const setState = (patch: Partial<BotChatState>) => {
	state = { ...state, ...patch };
	listeners.forEach(l => l());
};

const newId = () => `${Date.now().toString(36)}-${nextId++}`;

const save = () => {
	const { userId, messages } = state;
	if (!userId) return;
	// 保存できなくても、開いているあいだの会話は続けられる
	void AsyncStorage.setItem(CHAT_KEY, JSON.stringify({ userId, messages: messages.slice(-MAX_SAVED_MESSAGES) })).catch(() => {});
};

const setMessages = (messages: BotMessage[], patch: Partial<BotChatState> = {}) => {
	setState({ messages, ...patch });
	save();
};

const UNCONFIRMED = '結果を確認できませんでした。クラウドの一覧を確認してください。';

/** 保存した会話を読む。壊れたものは読み飛ばす。実行の途中でアプリが終わったものは、二重に起動しないよう未確認にする。 */
const toMessages = (raw: unknown): BotMessage[] => (Array.isArray(raw) ? raw : []).flatMap((m): BotMessage[] => {
	if (!m || typeof m !== 'object' || typeof m.id !== 'string' || typeof m.content !== 'string' || (m.role !== 'user' && m.role !== 'assistant')) return [];
	const actions = (Array.isArray(m.actions) ? m.actions : []).flatMap((item: Partial<BotActionItem> | null): BotActionItem[] => {
		const action = toBotAction(item?.action);
		if (!action) return [];
		if (item?.status === 'running') return [{ action, status: 'failed', error: UNCONFIRMED }];
		return [{
			action,
			...(item?.status === 'done' || item?.status === 'failed' ? { status: item.status } : {}),
			...(typeof item?.error === 'string' ? { error: item.error } : {}),
			...(typeof item?.sessionId === 'string' ? { sessionId: item.sessionId } : {}),
		}];
	});
	return [{
		id: m.id,
		role: m.role,
		content: m.content,
		...(actions.length ? { actions } : {}),
		...(typeof m.modelLabel === 'string' ? { modelLabel: m.modelLabel } : {}),
		...(m.failed === true ? { failed: true } : {}),
	}];
});

const readOwn = async (key: string, userId: string): Promise<Record<string, unknown> | null> => {
	try {
		const parsed = JSON.parse(await AsyncStorage.getItem(key) ?? 'null') as Record<string, unknown> | null;
		return parsed?.userId === userId ? parsed : null;
	} catch {
		return null;
	}
};

/** そのアカウントの会話と設定を読み込む。既に読んであれば何もしない。 */
export const openBotChat = async (userId: string): Promise<void> => {
	if (state.userId === userId) return;
	const mine = ++epoch;
	setState({ ...EMPTY, userId });
	const [chat, model] = await Promise.all([readOwn(CHAT_KEY, userId), readOwn(MODEL_KEY, userId)]);
	if (mine !== epoch) return;
	setState({ loaded: true, messages: toMessages(chat?.messages), model: typeof model?.model === 'string' ? model.model : '' });
};

export const setBotModel = (model: string): void => {
	setState({ model });
	if (state.userId) void AsyncStorage.setItem(MODEL_KEY, JSON.stringify({ userId: state.userId, model })).catch(() => {});
};

export const clearBotChat = (): void => {
	epoch++;
	setMessages([], { busy: false });
};

const answer = async (session: DivisionSession, context: () => Promise<BotAppContext>): Promise<void> => {
	const mine = epoch;
	let reply: BotMessage;
	try {
		const result = await askBot(session, state.messages, state.model, await context().catch(() => ({})));
		reply = {
			id: newId(),
			role: 'assistant',
			content: result.reply,
			...(result.actions.length ? { actions: result.actions.map(action => ({ action })) } : {}),
			...(result.modelLabel ? { modelLabel: result.modelLabel } : {}),
		};
	} catch (e) {
		reply = { id: newId(), role: 'assistant', content: botErrorText(e), failed: true };
	}
	if (mine === epoch) setMessages([...state.messages, reply], { busy: false });
};

const ready = (session: DivisionSession) => state.loaded && !state.busy && state.userId === session.userId;

/** 送る。送れる状態でなければ false (入力欄の文章を消さない)。 */
export const sendToBot = (session: DivisionSession, text: string, context: () => Promise<BotAppContext>): boolean => {
	const content = text.trim();
	if (!content || !ready(session)) return false;
	setMessages([...state.messages, { id: newId(), role: 'user', content }], { busy: true });
	void answer(session, context);
	return true;
};

/** 最後の失敗を消して、同じ質問をもう一度送る。 */
export const retryBot = (session: DivisionSession, context: () => Promise<BotAppContext>): void => {
	if (!ready(session) || !state.messages[state.messages.length - 1]?.failed) return;
	setMessages(state.messages.slice(0, -1), { busy: true });
	void answer(session, context);
};

const patchAction = (messageId: string, index: number, patch: Partial<BotActionItem>) => setMessages(state.messages.map(m => (
	m.id === messageId && m.actions
		? { ...m, actions: m.actions.map((item, i) => (i === index ? { ...item, ...patch } : item)) }
		: m
)));

/** 提案のボタンを押したとき。1 つの提案は 1 回だけ実行し、失敗したときだけ押し直せる。 */
export const pressBotAction = async (session: DivisionSession, messageId: string, index: number): Promise<void> => {
	const item = state.messages.find(m => m.id === messageId)?.actions?.[index];
	if (!item || isOpenAction(item.action) || state.userId !== session.userId) return;
	if (item.status === 'running' || item.status === 'done') return;
	patchAction(messageId, index, { status: 'running', error: undefined, sessionId: undefined });
	try {
		await runBotAction(session, item.action, created => patchAction(messageId, index, { sessionId: created.id }));
		patchAction(messageId, index, { status: 'done' });
	} catch (e) {
		patchAction(messageId, index, { status: 'failed', error: cloudErrorText(e) });
	}
};

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => { listeners.delete(listener); };
};
const getState = () => state;

/** 会話と設定。userId を渡すと、そのアカウントのものを読み込む。 */
export const useBotChat = (userId: string | undefined): BotChatState => {
	useEffect(() => { if (userId) void openBotChat(userId); }, [userId]);
	return useSyncExternalStore(subscribe, getState, getState);
};
