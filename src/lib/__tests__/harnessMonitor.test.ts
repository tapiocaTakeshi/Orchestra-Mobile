/** モバイルの承認と実行監視の判定 (FR-090〜092 / FR-095)。 */

import { approvalGate, approvalKey, connectionOf, reachedEnd } from '../harnessMonitor';

const approval = { requestSeq: 7, approvalId: 'APR-7', requestHash: 'abc' };

describe('approvalGate', () => {
	const open = { approval, seenKey: approvalKey(approval), connected: true, sending: false };

	it('opens only after the whole request was shown', () => {
		expect(approvalGate({ ...open, seenKey: null })).toEqual({ canApprove: false, canDeny: false, reason: 'unread' });
		expect(approvalGate(open)).toEqual({ canApprove: true, canDeny: true, reason: null });
	});

	it('does not carry over to a request with another hash', () => {
		expect(approvalGate({ ...open, approval: { ...approval, requestHash: 'def' } }).reason).toBe('unread');
	});

	it('allows only a denial without a hash', () => {
		const old = { ...approval, requestHash: null };
		expect(approvalGate({ ...open, approval: old, seenKey: approvalKey(old) })).toEqual({ canApprove: false, canDeny: true, reason: 'no_hash' });
	});

	it('stays closed while offline or sending', () => {
		expect(approvalGate({ ...open, connected: false }).canDeny).toBe(false);
		expect(approvalGate({ ...open, sending: true }).canApprove).toBe(false);
	});
});

describe('connectionOf', () => {
	const base = { lastSyncAt: 1_000, failed: false, syncing: false, active: true, now: 2_000 };

	it('tells a running host from a stopped one while connected', () => {
		expect(connectionOf(base)).toMatchObject({ link: 'connected', host: 'running' });
		expect(connectionOf({ ...base, active: false })).toMatchObject({ link: 'connected', host: 'stopped' });
	});

	it('reports unknown, with the last known state, after a failure or a silence', () => {
		expect(connectionOf({ ...base, failed: true })).toMatchObject({ link: 'disconnected', host: 'unknown', lastKnown: 'running' });
		expect(connectionOf({ ...base, now: 12_000 })).toMatchObject({ link: 'disconnected', host: 'unknown', fresh: false });
		expect(connectionOf({ ...base, failed: true, syncing: true })).toMatchObject({ link: 'syncing', host: 'unknown' });
	});

	it('knows nothing before the first sync', () => {
		expect(connectionOf({ ...base, lastSyncAt: null })).toEqual({ link: 'disconnected', host: 'unknown', lastKnown: null, ageMs: null, fresh: false });
	});
});

describe('reachedEnd', () => {
	it('needs the measured end of the content', () => {
		expect(reachedEnd({ offset: 0, viewport: 0, content: 0 })).toBe(false);
		expect(reachedEnd({ offset: 0, viewport: 500, content: 900 })).toBe(false);
		expect(reachedEnd({ offset: 400, viewport: 500, content: 900 })).toBe(true);
		expect(reachedEnd({ offset: 0, viewport: 500, content: 300 })).toBe(true);
	});
});
