/**
 * Orchestra IDE のリモートコントロール API の型。
 *
 * IDE 側の `src/vs/workbench/contrib/void/common/remoteControlTypes.ts` と
 * `kanbanServiceTypes.ts` に対応する。PROTOCOL_VERSION が食い違ったときは
 * アプリ側で警告を出す (どちらかを更新すれば直る)。
 */

export const PROTOCOL_VERSION = 1;

// ---------------------------------------------------------------------------
// カンバン
// ---------------------------------------------------------------------------

export type KanbanColumnRole = 'none' | 'todo' | 'in-progress' | 'done' | 'error';

export type KanbanPriority = 'urgent' | 'high' | 'normal' | 'low';

export const KANBAN_PRIORITIES: KanbanPriority[] = ['urgent', 'high', 'normal', 'low'];

export type KanbanChecklistItem = {
	id: string;
	text: string;
	done: boolean;
};

export type KanbanComment = {
	id: string;
	author: 'user' | 'agent';
	body: string;
	createdAt: number;
};

export type KanbanRunStatus = 'done' | 'error' | 'timeout' | 'canceled' | 'dry-run';

export type KanbanRunRecord = {
	status: KanbanRunStatus;
	startedAt: number;
	endedAt: number;
	threadId?: string;
	error?: string;
	summary?: string;
};

export type KanbanTask = {
	id: string;
	columnId: string;
	title: string;
	description: string;
	labels: string[];
	priority: KanbanPriority;
	dueDate: string;
	assignee: string;
	checklist: KanbanChecklistItem[];
	comments: KanbanComment[];
	agentEnabled: boolean;
	createdAt: number;
	updatedAt: number;
	runs: KanbanRunRecord[];
};

export type KanbanColumn = {
	id: string;
	title: string;
	role: KanbanColumnRole;
	wipLimit: number;
	color: string;
};

export type KanbanBoard = {
	version: 1;
	title: string;
	columns: KanbanColumn[];
	tasks: KanbanTask[];
	updatedAt: number;
};

export type KanbanRuntime = {
	isLoaded: boolean;
	source: { kind: 'file'; path: string } | { kind: 'storage' };
	isPolling: boolean;
	isRunning: boolean;
	awaitingApproval: boolean;
	runningTaskId: string | null;
	queuedTaskIds: string[];
	lastPolledAt: number | null;
	lastError?: string;
	autoRunEnabled: boolean;
};

export type KanbanState = {
	board: KanbanBoard;
	runtime: KanbanRuntime;
};

// ---------------------------------------------------------------------------
// Division プロジェクト
// ---------------------------------------------------------------------------

export type RoleAssignment = {
	role: string;
	provider: string;
	model: string;
};

export type DivisionProject = {
	projectId: string;
	name: string;
	agents: RoleAssignment[];
	isActive: boolean;
};

export type DivisionState = {
	projects: DivisionProject[];
	activeProjectIds: string[];
	configPath: string | null;
	hasProject: boolean;
};

export type ProviderModels = {
	provider: string;
	models: string[];
};

// ---------------------------------------------------------------------------
// IDE / チャット
// ---------------------------------------------------------------------------

export type IdeInfo = {
	protocolVersion: number;
	appName: string;
	version: string;
	workspaceName: string;
	workspaceFolders: string[];
	uiLanguage: string;
};

export type ChatMessage = {
	role: 'user' | 'assistant' | 'tool' | 'system' | 'checkpoint' | 'interrupted';
	text: string;
	toolName?: string;
	/** モデルの思考 (assistant)。古い IDE は返さない */
	reasoning?: string;
};

/** 目標ループの進め方。PC のチャット欄の「ループ」と同じ設定 */
export type GoalLoopMode = 'auto' | 'confirm';

/**
 * ツール承認ではなく、フローのレビューで止まっているときの中身。
 * goal-loop は「毎回確認」で未達のラウンドが終わったとき。承認 = 次のラウンドへ、却下 = ここで止める。
 */
export type PendingReview = {
	flowRole: string;
	title: string;
	content: string;
	completed: number;
	total: number;
	/** レビューする成果物 (マーケットリサーチ・仕様書・デザインなど)。全文は getReviewOutputs、編集して承認は approveTool の editedOutputs。古い IDE は返さない */
	outputs?: { role: string; mdFileName: string }[];
	/** content が長くて途中で切ってある */
	contentTruncated?: boolean;
};

/** 承認待ちの成果物の全文 (GET /api/chat/review) */
export type ReviewOutput = { role: string; mdFileName: string; mdFilePath: string; content: string };
export type ReviewOutputs = { flowRole: string; title: string; outputs: ReviewOutput[] };
export type EditedOutput = { mdFileName: string; mdContent: string };

/**
 * .division の下の文書 (PC: GET /api/documents、クラウド: GET /api/cloud-sessions/:id/documents)。path はワークスペースからの相対パス。
 * workflow (.division/workflow.json) はクラウドのセッションだけが一覧に載せる。
 * market-research (.division/market-research.md) は旧名 paper (.division/paper.md) で返ってきても normalizeDocumentKind で揃える
 */
export type DocumentKind = 'workflow' | 'market-research' | 'specification' | 'design' | 'output';
export type RemoteDocument = { path: string; name: string; kind: DocumentKind; size: number; mtime: number };
export type RemoteDocumentContent = { path: string; content: string; size: number; mtime: number };

/** Division Project 承認モード: Leader が計画を図にしたワークフロー案 (PC の IDE で止まっている) */
export type PendingWorkflow = {
	workflow: import('../lib/divisionWorkflow').DivisionWorkflow;
	input: string;
	leader?: string;
};

/** POST /api/chat/workflow: ワークフロー案への答え */
export type WorkflowAnswer =
	| { action: 'approve'; workflow?: import('../lib/divisionWorkflow').DivisionWorkflow }
	| { action: 'revise'; feedback: string }
	| { action: 'reject' };

export type ChatState = {
	threadId: string;
	messages: ChatMessage[];
	isRunning: boolean;
	awaitingApproval: boolean;
	/** フローのレビューで止まっているときの中身。古い IDE は返さない */
	pendingReview?: PendingReview | null;
	/** Leader のワークフロー案で止まっているときの中身 (answerWorkflow で答える)。古い IDE は返さない */
	pendingWorkflow?: PendingWorkflow | null;
	/** 目標ループの設定。チャットのモデルが Division API でなければ null、古い IDE は返さない */
	goalLoopMode?: GoalLoopMode | null;
	/** いまの計画と進み具合 (読み取りは lib/taskList.ts の toTaskGroups)。古い IDE は返さない */
	tasks?: unknown;
	error?: string;
};

export type ThreadSummary = {
	threadId: string;
	title: string;
	lastModified: string;
	messageCount: number;
};

/**
 * PC のチャットで `/remote-control` と打って同期されたスレッド。
 * 同期中は chat がこのスレッドになり、PC で別のチャットを開いても変わらない。
 */
export type RemoteSessionInfo = {
	threadId: string;
	title: string;
	/** 同期した時刻 (ms)。変わったら「同期された」と知らせる */
	syncedAt: number;
};

/** GET /api/state */
export type Snapshot = {
	ide: IdeInfo;
	division: DivisionState;
	kanban: KanbanState;
	chat: ChatState;
	threads: ThreadSummary[];
	/** 同期中のスレッド。同期していなければ null。古い IDE は返さない */
	remoteSession?: RemoteSessionInfo | null;
	/** .division の文書が変わるたびに進む。古い IDE は返さない */
	documentsRevision?: number;
	revision: number;
	generatedAt: number;
};

// ---------------------------------------------------------------------------
// 接続情報
// ---------------------------------------------------------------------------

export type Connection = {
	/** 例: http://192.168.0.12:39231 (末尾スラッシュなし) */
	url: string;
	token: string;
	/** 接続先を見分けるためのラベル。ペアリング時のワークスペース名を入れる */
	label: string;
	/**
	 * この接続を保存したときにログインしていた Division アカウント。
	 * 別のアカウントでログインしているあいだは一覧に出さず、使わない。
	 */
	ownerUserId?: string;
};

export type FileEntry = {
	name: string;
	isDirectory: boolean;
	path: string;
};
