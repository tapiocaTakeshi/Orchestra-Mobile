/**
 * モバイルの承認 (SC-07) と実行監視 (SC-08) の判定。画面と通信から切り離してあり、Node だけで確かめられる。
 */

/** 画面に出す更新の遅れの基準 (FR-090) */
export const FRESH_MS = 10_000;

export type HostState = 'running' | 'stopped' | 'unknown';
export type LinkState = 'connected' | 'syncing' | 'disconnected';

export type Connection = {
	link: LinkState;
	/** つながっていないあいだは unknown。最後に分かった状態を、いまの状態として出さない (FR-095) */
	host: HostState;
	/** 最後に同期できたときの状態。一度も同期できていなければ null */
	lastKnown: Exclude<HostState, 'unknown'> | null;
	/** 最後の同期からの経過。一度も同期できていなければ null */
	ageMs: number | null;
	fresh: boolean;
};

export const connectionOf = (input: { lastSyncAt: number | null; failed: boolean; syncing: boolean; active: boolean; now: number }): Connection => {
	const { lastSyncAt, failed, syncing, active, now } = input;
	const ageMs = lastSyncAt === null ? null : Math.max(0, now - lastSyncAt);
	const fresh = ageMs !== null && ageMs <= FRESH_MS;
	const link: LinkState = !failed && fresh ? 'connected' : syncing ? 'syncing' : 'disconnected';
	const lastKnown = lastSyncAt === null ? null : active ? 'running' : 'stopped';
	return { link, host: link === 'connected' && lastKnown ? lastKnown : 'unknown', lastKnown, ageMs, fresh };
};

/** 承認の中身のうち、確定できるかどうかの判断に使うもの */
export type ApprovalIdentity = { requestSeq: number; approvalId: string | null; requestHash: string | null };

/** 同じ承認要求かどうかを見分ける鍵。ハッシュが変われば別の要求として扱い、読み直しを求める */
export const approvalKey = (a: ApprovalIdentity): string => JSON.stringify([a.requestSeq, a.approvalId, a.requestHash]);

export type ApprovalGate = { canApprove: boolean; canDeny: boolean; reason: 'sending' | 'offline' | 'unread' | 'no_hash' | null };

/** 全項目を表示した後にだけ決められる。ハッシュの無い要求は内容に結び付けられないので、却下だけできる (FR-091 / FR-092) */
export const approvalGate = (input: { approval: ApprovalIdentity; seenKey: string | null; connected: boolean; sending: boolean }): ApprovalGate => {
	if (input.sending) return { canApprove: false, canDeny: false, reason: 'sending' };
	if (!input.connected) return { canApprove: false, canDeny: false, reason: 'offline' };
	if (input.seenKey !== approvalKey(input.approval)) return { canApprove: false, canDeny: false, reason: 'unread' };
	if (!input.approval.requestHash) return { canApprove: false, canDeny: true, reason: 'no_hash' };
	return { canApprove: true, canDeny: true, reason: null };
};

/** スクロールの位置から、終わりまで表示したかを決める。中身か枠の高さがまだ測れていなければ false */
export const reachedEnd = (input: { offset: number; viewport: number; content: number }): boolean =>
	input.viewport > 0 && input.content > 0 && input.offset + input.viewport >= input.content - 4;
