/**
 * CloudAgentsScreen (ホームのクラウド一覧とセッション詳細) の回帰テスト。仕様 FR-003 / FR-004 / FR-005、受け入れ条件1・8。
 *  (a) 一覧の取得に失敗したら、歓迎用の空状態ではなく失敗表示と再試行を出す (成功の 0 件なら空状態)
 *  (b) 送信に失敗しても入力文は残り、入力欄の直上に理由と再試行が出る
 *  (c) 再試行は同じ本文を送り、成功したら失敗表示を消す
 *  (d) 目標ループの継続 (continueGoal) の失敗は、入力欄が空でも同じ継続操作・引数で再試行できる
 *  (e) 入力を書き換えたら古い失敗表示を消す
 *  (f) 別操作 (続ける) の成功で古い失敗表示を消す (ISS-11)
 *  (g) 失敗後に送れない状態 (承認待ち) へ変わったら、再試行を消して理由と次の操作を出す (ISS-12)
 *  (h) ホームから PC へ新規送信: チャット作成後に本文送信が失敗したら、再試行は同じ threadId へ本文だけを送る (ISS-09)
 *  (i) PC 送信の失敗後に接続が切れたら、再試行の代わりに理由と「PCに再接続」を出す (ISS-12)
 *
 * ネットワーク・ストレージ・重い子コンポーネントはモックで切り離す。
 * 一覧と詳細はポーリングするので、各テストの後で必ず unmount してタイマーを残さない。
 */

import React from 'react';
import { act, create, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import type { CloudSession, CloudSessionEvent } from '../../lib/divisionCloud';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// --- 外部依存のモック --------------------------------------------------------

const mockAuth = { userId: 'user-1', email: 'me@example.com', accessToken: 'access-token', refreshToken: 'refresh-token' };

jest.mock('../../state/DivisionAuthContext', () => ({
	useDivisionAuth: () => ({ session: mockAuth, refreshSession: jest.fn() }),
}));
const mockPcClient = { newThread: jest.fn(), sendPrompt: jest.fn() };
const mockRefresh = jest.fn(async () => undefined);
const appDisconnected = () => ({ connection: null, connectionStatus: 'disconnected', snapshot: null, client: null, connect: jest.fn(), invalidate: jest.fn(), refresh: mockRefresh });
let mockAppState: Record<string, unknown> = appDisconnected();
jest.mock('../../state/AppContext', () => ({
	useApp: () => mockAppState,
}));
jest.mock('../../state/useRemoteDevices', () => ({ useRemoteDevices: () => ({ devices: [] }) }));
jest.mock('../../state/cloudStorage', () => ({
	clearLastCloudRepo: jest.fn(async () => undefined),
	loadLastCloudModel: jest.fn(async () => null),
	loadLastCloudRepo: jest.fn(async () => null),
	saveLastCloudModel: jest.fn(async () => undefined),
	saveLastCloudRepo: jest.fn(async () => undefined),
}));
jest.mock('../../lib/remoteNotifications', () => ({ notifyRemoteEvent: jest.fn(async () => undefined) }));
jest.mock('../TuningScreen', () => ({ TuningScreen: () => null }));
// 下から出るシートも Modal なので、見出しと中身だけ出す
jest.mock('../../components/BottomSheet', () => {
	const ReactActual = jest.requireActual('react');
	return { BottomSheet: ({ title, children }: { title: string; children: React.ReactNode }) => ReactActual.createElement('sheet-stub', { title }, children) };
});
jest.mock('../../components/DecisionInbox', () => ({ DecisionInbox: () => null }));
jest.mock('../../components/CloudProjectPicker', () => ({
	CloudProjectPicker: () => null,
	useCloudProjects: () => ({ projects: [], loading: false, error: null, reload: jest.fn() }),
}));
jest.mock('../../components/CloudPullRequest', () => {
	const actual = jest.requireActual('../../components/CloudPullRequest');
	return {
		...actual,
		PullRequestBar: () => null,
		PullRequestSheet: () => null,
		RepoPullRequests: () => null,
		usePullRequestInfo: () => ({ status: 'none' }),
	};
});
jest.mock('../../components/GitHubRepoPicker', () => {
	const actual = jest.requireActual('../../components/GitHubRepoPicker');
	return { ...actual, useGitHubConnection: () => ({ status: 'disconnected', reload: jest.fn() }) };
});
// TextInput (react-native-web) は node 環境で document を参照するので、入力欄は軽量スタブにする
jest.mock('react-native', () => {
	const actual = jest.requireActual('react-native');
	const ReactActual = jest.requireActual('react');
	// AppState (react-native-web) は node 環境では購読を返さないので、常に前面の状態にする
	const AppState = { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) };
	// Image は uri の画像を読み込むときに window を参照する
	return { ...actual, AppState, Image: (props: object) => ReactActual.createElement('image-stub', props), TextInput: (props: object) => ReactActual.createElement('input-stub', props) };
});
const mockToastShow = jest.fn();
jest.mock('../../components/ui', () => {
	const actual = jest.requireActual('../../components/ui');
	// Sheet (Modal) は node 環境で描けないので中身だけ出す
	return { ...actual, useToast: () => ({ show: mockToastShow, hide: jest.fn() }), Sheet: ({ children }: { children: React.ReactNode }) => children };
});

const mockListCloudSessions = jest.fn();
const mockFetchCloudEvents = jest.fn();
const mockSendCloudMessage = jest.fn();
const mockResumeCloudSession = jest.fn();
const mockFetchCloudMedia = jest.fn();
jest.mock('../../lib/divisionCloud', () => {
	const actual = jest.requireActual('../../lib/divisionCloud');
	return {
		...actual,
		listCloudSessions: (...args: unknown[]) => mockListCloudSessions(...args),
		fetchCloudEvents: (...args: unknown[]) => mockFetchCloudEvents(...args),
		sendCloudMessage: (...args: unknown[]) => mockSendCloudMessage(...args),
		resumeCloudSession: (...args: unknown[]) => mockResumeCloudSession(...args),
		fetchCloudMedia: (...args: unknown[]) => mockFetchCloudMedia(...args),
		// 承認カードの読み込みは通信しない
		getCloudCommandApproval: async () => null,
		getCloudApproval: async () => null,
		getCloudWorkflowProposal: async () => null,
	};
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CloudAgentsScreen } = require('../CloudAgentsScreen') as typeof import('../CloudAgentsScreen');

// --- テストデータ ------------------------------------------------------------

const baseSession = (over: Partial<CloudSession> = {}): CloudSession => ({
	id: 's1',
	title: 'README を直す',
	prompt: 'README を直して',
	status: 'idle',
	model: null,
	modelLabel: null,
	projectId: null,
	workspaceName: null,
	workspaceInfo: null,
	summary: null,
	errorMsg: null,
	changedFiles: 0,
	lastSeq: 0,
	createdAt: '2026-11-08T00:00:00.000Z',
	updatedAt: '2026-11-08T00:00:00.000Z',
	startedAt: '2026-11-08T00:00:00.000Z',
	completedAt: null,
	goalLoop: 'off',
	goalMaxRounds: null,
	approvalMode: false,
	...over,
});

/** 「毎回確認」で止まった目標ループ (最後が next: 'paused' のレビュー) */
const pausedEvents: CloudSessionEvent[] = [
	{ seq: 1, type: 'user', data: { text: 'テストを直して' }, createdAt: '2026-11-08T00:00:00.000Z' },
	{ seq: 2, type: 'review', data: { status: 'done', round: 1, next: 'paused', criteria: [{ index: 1, text: 'テストが通る', met: false }], summary: '一部未達' }, createdAt: '2026-11-08T00:00:01.000Z' },
];

// --- ヘルパー ----------------------------------------------------------------

const texts = (root: ReactTestInstance): string[] =>
	root.findAll(n => n.children.length > 0 && n.children.every(c => typeof c === 'string')).map(n => n.children.join(''));
const hasText = (root: ReactTestInstance, part: string) => texts(root).some(t => t.includes(part));

/** title / accessibilityLabel で押せるノードを探す (外側のラッパーだけ) */
const findButtons = (root: ReactTestInstance, label: string): ReactTestInstance[] =>
	root.findAll(n => {
		if ((n.props?.title !== label && n.props?.accessibilityLabel !== label) || typeof n.props?.onPress !== 'function') return false;
		const p = n.parent;
		return !(p && (p.props?.title === label || p.props?.accessibilityLabel === label) && typeof p.props?.onPress === 'function');
	});

const press = async (node: ReactTestInstance) => {
	await act(async () => {
		node.props.onPress({ stopPropagation: () => undefined, preventDefault: () => undefined });
	});
};

const composer = (root: ReactTestInstance): ReactTestInstance =>
	root.findAll(n => n.type === ('input-stub' as unknown) && n.props.accessibilityLabel === '追加の指示')[0];

const type = async (root: ReactTestInstance, text: string) => {
	await act(async () => { composer(root).props.onChangeText(text); });
};

let renderer: ReactTestRenderer | null = null;

const render = async (props: Parameters<typeof CloudAgentsScreen>[0] = {}): Promise<ReactTestInstance> => {
	await act(async () => { renderer = create(<CloudAgentsScreen {...props} />); });
	// 一覧・イベントの非同期取得を流す
	await act(async () => { await Promise.resolve(); });
	return renderer!.root;
};

beforeEach(() => {
	mockListCloudSessions.mockReset();
	mockFetchCloudEvents.mockReset();
	mockSendCloudMessage.mockReset();
	mockResumeCloudSession.mockReset();
	mockPcClient.newThread.mockReset();
	mockPcClient.sendPrompt.mockReset();
	mockRefresh.mockClear();
	mockToastShow.mockReset();
	mockAppState = appDisconnected();
});

afterEach(async () => {
	if (renderer) {
		await act(async () => { renderer!.unmount(); });
		renderer = null;
	}
});

// --- (a) 一覧の状態 -----------------------------------------------------------

describe('CloudAgentsScreen 一覧の状態 (FR-004 / FR-008)', () => {
	it('成功して 0 件なら、次の操作を示す空状態を出す', async () => {
		mockListCloudSessions.mockResolvedValue([]);
		const root = await render({ onOpenPcChat: jest.fn(), headerTitle: 'ホーム' });
		expect(hasText(root, 'エージェントを動かす')).toBe(true);
		expect(findButtons(root, '再試行')).toHaveLength(0);
	});

	it('取得に失敗したら空状態を出さず、失敗理由と再試行を出す。再試行で読み直すと一覧が出る', async () => {
		mockListCloudSessions.mockRejectedValueOnce(new Error('ネットワークに接続できません'));
		const root = await render({ onOpenPcChat: jest.fn(), headerTitle: 'ホーム' });
		expect(hasText(root, 'ネットワークに接続できません')).toBe(true);
		expect(hasText(root, 'エージェントを動かす')).toBe(false);

		mockListCloudSessions.mockResolvedValue([baseSession()]);
		await press(findButtons(root, '再試行')[0]);
		expect(hasText(root, 'ネットワークに接続できません')).toBe(false);
		expect(hasText(root, 'README を直す')).toBe(true);
	});
});

// --- デザイン改善の回帰 (FR-003 / FR-005 / FR-008 / FR-012) -------------------------

describe('CloudAgentsScreen ホームの見た目と読み上げ (FR-003 / FR-005 / FR-008 / FR-012)', () => {
	const homeProps = { onOpenPcChat: jest.fn(), headerTitle: 'ホーム' };

	/** 題名から押せる行を辿る */
	const rowOf = (root: ReactTestInstance, title: string): ReactTestInstance => {
		let cur: ReactTestInstance | null = root.findAll(n => n.children.length > 0 && n.children.every(c => typeof c === 'string') && n.children.join('') === title)[0] ?? null;
		while (cur && typeof cur.props?.onPress !== 'function') cur = cur.parent;
		if (!cur) throw new Error(`「${title}」の行が見つかりません`);
		return cur;
	};
	const iconNames = (node: ReactTestInstance): string[] =>
		node.findAll(n => typeof n.props?.name === 'string' && typeof n.props?.size === 'number').map(n => n.props.name as string);

	it('止まっている状態は、色だけでなく状態ごとに形の違うアイコンで示す', async () => {
		mockListCloudSessions.mockResolvedValue([
			baseSession({ id: 'a', title: '完了した作業', status: 'idle' }),
			baseSession({ id: 'b', title: '承認を待つ作業', status: 'awaiting_approval' }),
			baseSession({ id: 'c', title: '失敗した作業', status: 'failed' }),
			baseSession({ id: 'd', title: '止めた作業', status: 'cancelled' }),
		]);
		const root = await render(homeProps);
		expect(iconNames(rowOf(root, '完了した作業'))).toContain('check-circle');
		expect(iconNames(rowOf(root, '承認を待つ作業'))).toContain('pause-circle');
		expect(iconNames(rowOf(root, '失敗した作業'))).toContain('alert-circle');
		expect(iconNames(rowOf(root, '止めた作業'))).toContain('slash');
	});

	it('一覧の絞り込みは、各ボタンの押せる枠を高さ 44 以上にする', async () => {
		mockListCloudSessions.mockResolvedValue(
			Array.from({ length: 6 }, (_, i) => baseSession({ id: `s${i}`, title: `作業 ${i}` })),
		);
		const root = await render(homeProps);
		const isTab = (n: ReactTestInstance | null) => n?.props?.accessibilityRole === 'tab' && typeof n.props?.onPress === 'function';
		const tabs = root.findAll(n => isTab(n) && !isTab(n.parent));
		expect(tabs.length).toBeGreaterThanOrEqual(2);
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		const { StyleSheet } = require('react-native') as typeof import('react-native');
		for (const tab of tabs) {
			const style = StyleSheet.flatten(tab.props.style) as { minHeight?: number };
			expect(style.minHeight).toBeGreaterThanOrEqual(44);
		}
	});

	it('送信ボタンは、押せないあいだ理由を読み上げ、指示を書くとヒントが消える', async () => {
		mockListCloudSessions.mockResolvedValue([]);
		const root = await render(homeProps);
		const send = () => findButtons(root, 'セッションを起動')[0];
		expect(send().props.accessibilityHint).toBe('指示を書くと送信できます');
		expect(send().props.accessibilityState?.disabled ?? send().props.disabled).toBe(true);

		const input = root.findAll(n => n.type === ('input-stub' as unknown) && n.props.accessibilityLabel === 'エージェントへの指示')[0];
		await act(async () => { input.props.onChangeText('README を直して'); });
		expect(send().props.accessibilityHint).toBeUndefined();
	});

	it('設定の確認が要るチップだけ、警告を読み上げのヒントと「!」のアイコンでも示す', async () => {
		mockListCloudSessions.mockResolvedValue([]);
		const root = await render(homeProps);
		const chip = (prefix: string) => {
			const isChip = (n: ReactTestInstance | null) => n?.props?.accessibilityRole === 'button' && typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(prefix) && typeof n.props?.onPress === 'function';
			return root.findAll(n => isChip(n) && !isChip(n.parent))[0];
		};
		// GitHub 未連携・URL 未入力なので「始める場所」は確認が要る
		const source = chip('始める場所: ');
		expect(source.props.accessibilityHint).toBe('設定の確認が必要です');
		expect(iconNames(source)).toContain('alert-circle');
		// 既定のモデルは確認不要なのでヒントもアイコンも出さない
		const model = chip('モデル: ');
		expect(model.props.accessibilityHint).toBeUndefined();
		expect(iconNames(model)).not.toContain('alert-circle');
	});
});

// --- (b)〜(e) 詳細の送信・再試行 ---------------------------------------------

describe('CloudAgentsScreen セッション詳細の送信失敗と再試行 (FR-003 / FR-005)', () => {
	const openDetail = async (events: CloudSessionEvent[] = [], session = baseSession()) => {
		mockListCloudSessions.mockResolvedValue([session]);
		mockFetchCloudEvents.mockResolvedValue({ events, session });
		return render({ initialSessionId: 's1' });
	};

	it('スクリーンショットはツールの行を開かなくても出て、録画は押すまで読み込まない', async () => {
		mockFetchCloudMedia.mockReset();
		mockFetchCloudMedia.mockResolvedValue('AAAA');
		const media = (id: string, mime: string) => [{ id, mime, name: `${id}.x`, size: 3, width: 4, height: 3, caption: id }];
		const root = await openDetail([
			{ seq: 1, type: 'tool', data: { name: 'screenshot', ok: true, output: '', media: media('完成画面', 'image/png') }, createdAt: '' },
			{ seq: 2, type: 'tool', data: { name: 'record_video', ok: true, output: '', media: media('操作の流れ', 'video/mp4') }, createdAt: '' },
		]);
		await act(async () => { await Promise.resolve(); });
		expect(mockFetchCloudMedia.mock.calls.map(c => c[2])).toEqual(['完成画面']);
		expect(findButtons(root, 'スクリーンショット 完成画面。拡大する')).toHaveLength(1);

		await press(findButtons(root, '録画 操作の流れ を読み込む')[0]);
		expect(mockFetchCloudMedia.mock.calls.map(c => c[2])).toEqual(['完成画面', '操作の流れ']);
		expect(root.findAll(n => n.type === ('video' as unknown) && n.props.src === 'data:video/mp4;base64,AAAA')).toHaveLength(1);
	});

	it('通常送信の失敗: 入力文が残り、理由と再試行が出る。再試行は同じ本文を送り、成功で表示を消す', async () => {
		const root = await openDetail();
		await type(root, '  テストも追加して  ');

		mockSendCloudMessage.mockRejectedValueOnce(new Error('タイムアウトしました'));
		await press(findButtons(root, '送信')[0]);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(mockAuth, 's1', 'テストも追加して');
		expect(composer(root).props.value).toBe('  テストも追加して  ');
		expect(hasText(root, '送信できませんでした: タイムアウトしました')).toBe(true);
		const retry = findButtons(root, '再試行');
		expect(retry).toHaveLength(1);

		mockSendCloudMessage.mockResolvedValueOnce(baseSession({ lastSeq: 1 }));
		await press(retry[0]);
		expect(mockSendCloudMessage).toHaveBeenCalledTimes(2);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(mockAuth, 's1', 'テストも追加して');
		expect(hasText(root, '送信できませんでした')).toBe(false);
		expect(findButtons(root, '再試行')).toHaveLength(0);
		expect(composer(root).props.value).toBe('');
	});

	it('長いログを貼ると添付になり、本文が無くても送れる。失敗したら添付を残し、成功したら消す', async () => {
		const root = await openDetail();
		const log = 'error line\n'.repeat(500);
		await type(root, log);
		expect(composer(root).props.value).toBe('');
		expect(hasText(root, '貼り付けたテキスト')).toBe(true);

		const sent = [mockAuth, 's1', '添付したファイルを確認してください。', { attachments: [expect.objectContaining({ kind: 'paste', text: log })] }];
		mockSendCloudMessage.mockRejectedValueOnce(new Error('タイムアウトしました'));
		await press(findButtons(root, '送信')[0]);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(...sent);
		expect(hasText(root, '貼り付けたテキスト')).toBe(true);

		mockSendCloudMessage.mockResolvedValueOnce(baseSession({ lastSeq: 1 }));
		await press(findButtons(root, '再試行')[0]);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(...sent);
		expect(hasText(root, '貼り付けたテキスト')).toBe(false);
	});

	it('貼り付けた添付は外せる', async () => {
		const root = await openDetail();
		await type(root, 'x'.repeat(5_000));
		await press(findButtons(root, '貼り付けたテキスト を外す')[0]);
		expect(hasText(root, '貼り付けたテキスト')).toBe(false);
	});

	it('空白だけの入力では送信しない', async () => {
		const root = await openDetail();
		await type(root, '   ');
		await press(findButtons(root, '送信')[0]);
		expect(mockSendCloudMessage).not.toHaveBeenCalled();
	});

	it('目標継続の失敗: 入力欄が空でも再試行が出て、通常送信ではなく同じ継続操作・引数で送り直す', async () => {
		const root = await openDetail(pausedEvents);
		expect(composer(root).props.value).toBe('');

		mockSendCloudMessage.mockRejectedValueOnce(new Error('接続が切れました'));
		await press(findButtons(root, '次のラウンドへ進む')[0]);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(mockAuth, 's1', '', { continueGoal: true });
		expect(hasText(root, '次のラウンドへ進めませんでした: 接続が切れました')).toBe(true);

		const retry = findButtons(root, '再試行');
		expect(retry).toHaveLength(1);
		mockSendCloudMessage.mockResolvedValueOnce(baseSession({ lastSeq: 3 }));
		await press(retry[0]);
		expect(mockSendCloudMessage).toHaveBeenCalledTimes(2);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(mockAuth, 's1', '', { continueGoal: true });
		expect(hasText(root, '次のラウンドへ進めませんでした')).toBe(false);
	});

	it('目標継続の失敗: 追加指示付きなら、その指示を保ったまま継続を再試行する', async () => {
		const root = await openDetail(pausedEvents);
		await type(root, 'lint も直して');

		mockSendCloudMessage.mockRejectedValueOnce(new Error('接続が切れました'));
		await press(findButtons(root, '次のラウンドへ進む')[0]);
		mockSendCloudMessage.mockResolvedValueOnce(baseSession({ lastSeq: 3 }));
		await press(findButtons(root, '再試行')[0]);
		expect(mockSendCloudMessage).toHaveBeenLastCalledWith(mockAuth, 's1', 'lint も直して', { continueGoal: true });
	});

	it('失敗後に入力を書き換えたら、古い失敗表示と再試行を消す', async () => {
		const root = await openDetail();
		await type(root, '最初の指示');
		mockSendCloudMessage.mockRejectedValueOnce(new Error('タイムアウトしました'));
		await press(findButtons(root, '送信')[0]);
		expect(hasText(root, '送信できませんでした')).toBe(true);

		await type(root, '書き直した指示');
		expect(hasText(root, '送信できませんでした')).toBe(false);
		expect(findButtons(root, '再試行')).toHaveLength(0);
		expect(composer(root).props.value).toBe('書き直した指示');
	});

	it('失敗後に別の操作 (続ける) が成功したら、古い失敗表示と再試行を消す (ISS-11)', async () => {
		const failed = baseSession({ status: 'failed' });
		const root = await openDetail([{ seq: 1, type: 'user', data: { text: '最初' }, createdAt: '2026-11-08T00:00:00.000Z' }], failed);
		await type(root, '追加の指示');
		mockSendCloudMessage.mockRejectedValueOnce(new Error('タイムアウトしました'));
		await press(findButtons(root, '送信')[0]);
		expect(hasText(root, '送信できませんでした')).toBe(true);

		mockResumeCloudSession.mockResolvedValueOnce(baseSession({ status: 'running' }));
		await press(findButtons(root, '続ける')[0]);
		expect(mockResumeCloudSession).toHaveBeenCalled();
		expect(hasText(root, '送信できませんでした')).toBe(false);
		expect(findButtons(root, '再試行')).toHaveLength(0);
		// 入力は消さない (送信されていない)
		expect(composer(root).props.value).toBe('追加の指示');
	});

	it('失敗後にポーリングで承認待ちへ変わったら、押せない再試行は出さず理由と次の操作を出す (ISS-12)', async () => {
		const root = await openDetail();
		await type(root, '追加の指示');
		mockSendCloudMessage.mockRejectedValueOnce(new Error('タイムアウトしました'));
		await press(findButtons(root, '送信')[0]);
		expect(findButtons(root, '再試行')).toHaveLength(1);

		const awaiting = baseSession({ status: 'awaiting_approval' });
		mockFetchCloudEvents.mockResolvedValue({ events: [], session: awaiting });
		// 次のポーリング (2 秒) を待つ
		await act(async () => { await new Promise(r => setTimeout(r, 2_200)); });
		expect(hasText(root, '送信できませんでした')).toBe(true);
		expect(hasText(root, '現在は再試行できません。承認待ちのため')).toBe(true);
		expect(findButtons(root, '再試行')).toHaveLength(0);
	});
});

// --- (h)(i) ホームから PC への新規送信 ------------------------------------------

describe('CloudAgentsScreen ホームから PC への新規送信の失敗と再試行 (FR-003 / ISS-09 / ISS-12)', () => {
	const homeProps = { onOpenPcChat: jest.fn(), headerTitle: 'ホーム' };
	const appConnected = (status = 'connected') => ({
		...appDisconnected(),
		connection: { url: 'http://pc', token: 't', label: 'my-pc' },
		connectionStatus: status,
		client: mockPcClient,
	});

	const homeComposer = (root: ReactTestInstance) =>
		root.findAll(n => n.type === ('input-stub' as unknown) && n.props.accessibilityLabel === 'エージェントへの指示')[0];

	/** 送り先を PC にして本文を入れ、送信まで進める */
	const sendFromHome = async (prompt: string) => {
		mockListCloudSessions.mockResolvedValue([]);
		mockAppState = appConnected();
		homeProps.onOpenPcChat = jest.fn();
		const root = await render(homeProps);
		await press(findButtons(root, '送り先: クラウド。変更する')[0]);
		const pcRow = root.findAll(n => typeof n.props?.onPress === 'function' && n.props?.accessibilityState?.disabled === false && n.props?.accessibilityState?.selected === false
			&& !(n.parent && typeof n.parent.props?.onPress === 'function' && n.parent.props?.accessibilityState?.disabled === false));
		await press(pcRow[0]);
		await act(async () => { homeComposer(root).props.onChangeText(prompt); });
		await press(findButtons(root, 'PC my-pc に送る')[0]);
		return root;
	};

	it('チャット作成後に本文送信が失敗したら、入力を残し、再試行は同じ threadId へ本文だけを送る (チャットを重複作成しない)', async () => {
		mockPcClient.newThread.mockResolvedValue({ threadId: 't-new', messages: [], isRunning: false, awaitingApproval: false });
		mockPcClient.sendPrompt.mockRejectedValueOnce(new Error('タイムアウトしました'));
		const root = await sendFromHome('ログインを直して');

		expect(mockPcClient.newThread).toHaveBeenCalledTimes(1);
		expect(mockPcClient.sendPrompt).toHaveBeenLastCalledWith('ログインを直して', { threadId: 't-new' });
		expect(hasText(root, 'PC への本文を送信できませんでした: タイムアウトしました')).toBe(true);
		expect(homeComposer(root).props.value).toBe('ログインを直して');
		expect(mockToastShow).not.toHaveBeenCalledWith(expect.anything(), 'error');
		expect(homeProps.onOpenPcChat).not.toHaveBeenCalled();

		const retry = findButtons(root, '同じチャットへ再試行');
		expect(retry).toHaveLength(1);
		mockPcClient.sendPrompt.mockResolvedValueOnce({ threadId: 't-new' });
		await press(retry[0]);
		expect(mockPcClient.newThread).toHaveBeenCalledTimes(1);
		expect(mockPcClient.sendPrompt).toHaveBeenCalledTimes(2);
		expect(mockPcClient.sendPrompt).toHaveBeenLastCalledWith('ログインを直して', { threadId: 't-new' });
		expect(hasText(root, 'PC への本文を送信できませんでした')).toBe(false);
		expect(homeComposer(root).props.value).toBe('');
		expect(homeProps.onOpenPcChat).toHaveBeenCalledTimes(1);
	});

	it('チャット作成そのものが失敗したら、再試行で作成からやり直す', async () => {
		mockPcClient.newThread.mockRejectedValueOnce(new Error('PC が応答しません'));
		const root = await sendFromHome('テストを足して');
		expect(mockPcClient.sendPrompt).not.toHaveBeenCalled();
		expect(hasText(root, 'PC にチャットを作れませんでした: PC が応答しません')).toBe(true);

		mockPcClient.newThread.mockResolvedValueOnce({ threadId: 't-2', messages: [], isRunning: false, awaitingApproval: false });
		mockPcClient.sendPrompt.mockResolvedValueOnce({ threadId: 't-2' });
		await press(findButtons(root, '再試行')[0]);
		expect(mockPcClient.newThread).toHaveBeenCalledTimes(2);
		expect(mockPcClient.sendPrompt).toHaveBeenLastCalledWith('テストを足して', { threadId: 't-2' });
		expect(homeProps.onOpenPcChat).toHaveBeenCalledTimes(1);
	});

	it('失敗後に本文を書き換えたら、古い失敗表示と再試行を消す', async () => {
		mockPcClient.newThread.mockResolvedValue({ threadId: 't-new', messages: [], isRunning: false, awaitingApproval: false });
		mockPcClient.sendPrompt.mockRejectedValueOnce(new Error('タイムアウトしました'));
		const root = await sendFromHome('最初の指示');
		expect(hasText(root, 'PC への本文を送信できませんでした')).toBe(true);
		await act(async () => { homeComposer(root).props.onChangeText('書き直した指示'); });
		expect(hasText(root, 'PC への本文を送信できませんでした')).toBe(false);
		expect(findButtons(root, '同じチャットへ再試行')).toHaveLength(0);
	});

	it('失敗後に接続が切れたら、再試行を消して理由と「PCに再接続」を出す。自動では送り直さない', async () => {
		mockPcClient.newThread.mockResolvedValue({ threadId: 't-new', messages: [], isRunning: false, awaitingApproval: false });
		mockPcClient.sendPrompt.mockRejectedValueOnce(new Error('タイムアウトしました'));
		const root = await sendFromHome('最初の指示');

		mockAppState = appConnected('lost');
		await act(async () => { renderer!.update(<CloudAgentsScreen {...homeProps} />); });
		expect(hasText(root, '現在は再試行できません。PC との接続が切れています')).toBe(true);
		expect(findButtons(root, '同じチャットへ再試行')).toHaveLength(0);
		const reconnect = findButtons(root, 'PCに再接続');
		expect(reconnect).toHaveLength(1);
		await press(reconnect[0]);
		expect(mockRefresh).toHaveBeenCalled();
		expect(mockPcClient.sendPrompt).toHaveBeenCalledTimes(1);
		// 本文は保持している
		expect(homeComposer(root).props.value).toBe('最初の指示');
	});
});

// --- ワークフローの並列ノードの分岐 ------------------------------------------------

describe('CloudAgentsScreen 並列ノードの分岐', () => {
	const at = (s: number) => new Date(Date.UTC(2026, 10, 8, 0, 0, s)).toISOString();
	const events: CloudSessionEvent[] = [
		{ seq: 1, type: 'user', data: { text: 'アプリを作って' }, createdAt: at(0) },
		{ seq: 2, type: 'plan', data: { leaderModel: 'L', tasks: [
			{ index: 0, role: 'searcher', roleName: '調査', title: '市場を調べる', parallel: 'p1' },
			{ index: 1, role: 'designer', roleName: 'デザイン', title: '画面を描く', parallel: 'p1' },
		] }, createdAt: at(1) },
		{ seq: 3, type: 'task', data: { index: 0, role: 'searcher', roleName: '調査', title: '市場を調べる', status: 'start' }, createdAt: at(2) },
		{ seq: 4, type: 'assistant', data: { text: '調査の結論', role: 'searcher' }, createdAt: at(3) },
		{ seq: 5, type: 'task', data: { index: 0, role: 'searcher', roleName: '調査', status: 'done', summary: '調べた' }, createdAt: at(9) },
	];

	it('分岐ごとのタブにまとめ、まだ始まっていない分岐は待っていると出す', async () => {
		const session = baseSession({ status: 'running', model: 'division-project' });
		mockListCloudSessions.mockResolvedValue([session]);
		mockFetchCloudEvents.mockResolvedValue({ events, session });
		const root = await render({ initialSessionId: 's1' });

		expect(hasText(root, '並列実行')).toBe(true);
		expect(hasText(root, '2 分岐 · 1/2 完了')).toBe(true);
		expect(hasText(root, 'クラウドではサンドボックスを共有するので')).toBe(true);
		// 既定は最初の分岐 (動いている分岐がないので)。その返答がレーンの中に出る
		expect(hasText(root, '調査の結論')).toBe(true);

		const isTab = (n: ReactTestInstance | null) => n?.props?.accessibilityRole === 'tab' && typeof n.props?.onPress === 'function';
		const tabs = root.findAll(n => isTab(n) && !isTab(n.parent));
		expect(tabs).toHaveLength(2);
		await press(tabs[1]);
		expect(hasText(root, '画面を描く')).toBe(true);
		expect(hasText(root, '前の分岐が終わると始まります。')).toBe(true);
	});
});

// --- 途中の作業は 1 行、詳細は下からのシート ------------------------------------------

describe('CloudAgentsScreen 途中の作業とタスク一覧', () => {
	const at = (s: number) => new Date(Date.UTC(2026, 10, 8, 0, 0, s)).toISOString();
	const sheets = (root: ReactTestInstance) => root.findAll(n => (n.type as unknown) === 'sheet-stub');
	const work: CloudSessionEvent[] = [
		{ seq: 1, type: 'user', data: { text: '直して' }, createdAt: at(0) },
		{ seq: 2, type: 'assistant', data: { text: '原因を調べます', toolCall: { name: 'read_file', args: { path: 'a.ts' } } }, createdAt: at(3) },
		{ seq: 3, type: 'tool', data: { name: 'read_file', args: { path: 'a.ts' }, ok: true, output: 'ファイルの中身' }, createdAt: at(4) },
		{ seq: 4, type: 'tool', data: { name: 'update_plan', ok: true, output: '', plan: [{ step: '読む', status: 'completed' }, { step: '直す', status: 'in_progress' }] }, createdAt: at(5) },
	];
	const open = async (events: CloudSessionEvent[], status: CloudSession['status']) => {
		const session = baseSession({ status });
		mockListCloudSessions.mockResolvedValue([session]);
		mockFetchCloudEvents.mockResolvedValue({ events, session });
		return render({ initialSessionId: 's1' });
	};

	it('終わった作業は 1 行にまとめ、押すと思考とツールの出力をシートに出す。答えは会話に残す', async () => {
		const root = await open([...work, { seq: 5, type: 'assistant', data: { text: '直しました' }, createdAt: at(6) }], 'idle');
		expect(hasText(root, '直しました')).toBe(true);
		expect(hasText(root, '原因を調べます')).toBe(false);
		expect(sheets(root)).toHaveLength(0);
		await press(findButtons(root, '5 秒 作業、ツール 2 回')[0]);
		expect(sheets(root)).toHaveLength(1);
		expect(hasText(root, '原因を調べます')).toBe(true);
		expect(hasText(root, 'ファイルの中身')).toBe(true);
	});

	it('動いているあいだは「思考中」を 1 行で出し、押すとここまでの手順を出す', async () => {
		const root = await open(work, 'running');
		const row = findButtons(root, '思考中、原因を調べます');
		expect(row).toHaveLength(1);
		await press(row[0]);
		expect(sheets(root)[0].props.title).toBe('思考中');
		expect(hasText(root, '次の手順を考えています…')).toBe(true);
	});

	it('まだ何も始まっていなくても、状態の行とシートを出せる', async () => {
		const root = await open(work.slice(0, 1), 'running');
		await press(findButtons(root, '思考中')[0]);
		expect(hasText(root, 'まだ手順はありません。')).toBe(true);
	});

	it('タスク一覧は開かなくても見えていて、押すと全部出す', async () => {
		const root = await open(work, 'running');
		expect(hasText(root, '直す')).toBe(true);
		await press(findButtons(root, 'タスク 1/2 完了。作業中: 直す')[0]);
		expect(sheets(root)[0].props.title).toBe('タスク一覧');
	});
});
