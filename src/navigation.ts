/**
 * 画面の構成。タブバーは置かず、最初の画面 (接続中はチャット、未接続は接続先の一覧) から
 * メニューでページを開き、「戻る」で最初の画面に戻る。
 */

import type { IconName } from './components/ui';

export type PageKey = 'bot' | 'kanban' | 'projects' | 'cloud' | 'mcp' | 'social' | 'tuning' | 'actions' | 'settings' | 'documents';

export type PageEntry = {
	key: PageKey;
	label: string;
	icon: IconName;
	/**
	 * PC に繋いでいないと開けないページ。
	 * クラウド・共有・コストは Division 直結、Division のプロジェクト管理は
	 * Division API (Web のディビジョンプロジェクトと同じ一覧) を読むので、未接続でも開ける。
	 */
	needsConnection: boolean;
};

/** メニューに並べる順番。 */
export const PAGES: PageEntry[] = [
	{ key: 'bot', label: 'ボット', icon: 'music', needsConnection: false },
	{ key: 'kanban', label: 'カンバン', icon: 'columns', needsConnection: true },
	{ key: 'documents', label: '文書', icon: 'file-text', needsConnection: true },
	{ key: 'projects', label: 'プロジェクト', icon: 'folder', needsConnection: false },
	{ key: 'cloud', label: 'クラウド', icon: 'cloud', needsConnection: false },
	{ key: 'mcp', label: 'MCP', icon: 'package', needsConnection: false },
	{ key: 'social', label: '共有', icon: 'share-2', needsConnection: false },
	{ key: 'tuning', label: 'コスト', icon: 'bar-chart-2', needsConnection: false },
	{ key: 'actions', label: 'クイックアクション', icon: 'zap', needsConnection: true },
	{ key: 'settings', label: 'リモート接続', icon: 'link', needsConnection: true },
];

/**
 * ホームのナビゲーションドロワーに並べるページ。コストはホームの入力欄から、クラウドはホームそのもので扱うので置かない。
 * title はドロワーの行に出す名前 (読み上げにも使う)。label は短い名前で、ドロワーでは行に title を出す。
 */
export const DRAWER_PAGES: (PageEntry & { title: string })[] = [
	{ key: 'bot', label: 'ボット', title: 'オーケストラボット', icon: 'music', needsConnection: false },
	{ key: 'projects', label: 'プロジェクト', title: 'プロジェクト', icon: 'folder', needsConnection: false },
	{ key: 'kanban', label: 'カンバン', title: 'カンバン', icon: 'columns', needsConnection: true },
	{ key: 'documents', label: '文書', title: 'マーケットリサーチ・仕様書・デザイン', icon: 'file-text', needsConnection: true },
	{ key: 'actions', label: 'クイックアクション', title: 'クイックアクション', icon: 'zap', needsConnection: true },
	{ key: 'mcp', label: 'MCP', title: 'MCP サーバー', icon: 'link-2', needsConnection: false },
	{ key: 'settings', label: 'リモート接続', title: 'リモート接続', icon: 'radio', needsConnection: true },
	{ key: 'social', label: 'ソーシャル', title: 'ソーシャル (共有)', icon: 'share-2', needsConnection: false },
];

export const pagesFor = (connected: boolean): PageEntry[] =>
	PAGES.filter(p => connected || !p.needsConnection);

export const canOpenPage = (key: PageKey, connected: boolean): boolean =>
	pagesFor(connected).some(p => p.key === key);

/** ページの中から別のページを開くときのオプション。 */
export type OpenPageOptions = {
	/** クラウドのページを開いたら、このセッションの詳細をすぐ開く */
	cloudSessionId?: string;
};

/**
 * ページを開く。最初の画面のメニューから開くとそのページだけになり、ページの中から開くと
 * 重ねて開く (「戻る」で元のページへ戻る)。
 */
export type OpenPage = (page: PageKey, options?: OpenPageOptions) => void;

/**
 * ページの中から別のページを開いたときの重なり。同じページが既に下にあれば、そこまで戻す
 * (クラウド → カンバン → 「クラウドで開く」で、クラウドが 2 枚重ならないように)。
 */
export const pushPage = (stack: PageKey[], page: PageKey): PageKey[] => {
	const index = stack.indexOf(page);
	return index >= 0 ? stack.slice(0, index + 1) : [...stack, page];
};
