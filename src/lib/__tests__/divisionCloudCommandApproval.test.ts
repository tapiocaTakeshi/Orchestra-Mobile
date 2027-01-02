/**
 * 危険なコマンドの承認 (GET / POST .../command-approval と command_approval イベント) の補助関数。
 */

jest.mock('../divisionAuth', () => ({
	getDivisionSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
	getDivisionAccessToken: jest.fn(async () => 'jwt-token'),
}));

import {
	commandApprovalBody,
	commandApprovalEventText,
	toCloudCommandApproval,
	toCloudCommandApprovalEvent,
} from '../divisionCloud';

describe('command approval', () => {
	const none = { approvalId: null, requestHash: null, params: [], paths: [], hosts: [], risk: null, expectedResult: '' };

	it('reads the pending command, or null when nothing waits', () => {
		expect(toCloudCommandApproval({ requestSeq: 7, tool: 'run_command', command: 'rm -rf dist', reason: '再帰的な削除 (rm -r)', role: 'coder' }))
			.toEqual({ ...none, requestSeq: 7, tool: 'run_command', command: 'rm -rf dist', reason: '再帰的な削除 (rm -r)', role: 'coder' });
		expect(toCloudCommandApproval({ requestSeq: 3, command: 'git push' })).toEqual({ ...none, requestSeq: 3, tool: 'run_command', command: 'git push', reason: '' });
		expect(toCloudCommandApproval(null)).toBeNull();
		expect(toCloudCommandApproval({ command: 'x' })).toBeNull();
	});

	it('reads everything the approval is bound to', () => {
		const full = {
			requestSeq: 7, tool: 'run_command', command: 'rm -rf dist', reason: 'r', approvalId: 'APR-7', requestHash: 'abc',
			params: [{ name: 'command', value: 'rm -rf dist' }], paths: ['dist'], hosts: ['?'], risk: 'high' as const, expectedResult: 'dist が消えます',
		};
		expect(toCloudCommandApproval(full)).toEqual(full);
		expect(toCloudCommandApproval({ ...full, risk: 'low' })?.risk).toBeNull();
	});

	it('returns the hash of the shown request, and the feedback only when there is some', () => {
		expect(commandApprovalBody({ requestSeq: 7, requestHash: 'abc', action: 'approve' })).toEqual({ requestSeq: 7, requestHash: 'abc', action: 'approve' });
		expect(commandApprovalBody({ requestSeq: 7, requestHash: 'abc', action: 'deny', feedback: '  PR で出すので不要 ' }))
			.toEqual({ requestSeq: 7, requestHash: 'abc', action: 'deny', feedback: 'PR で出すので不要' });
		expect(commandApprovalBody({ requestSeq: 7, requestHash: null, action: 'deny', feedback: '   ' })).toEqual({ requestSeq: 7, action: 'deny' });
	});

	it('describes the request and the answer on the timeline', () => {
		const pending = toCloudCommandApprovalEvent({ status: 'pending', command: 'git push', reason: 'git のプッシュ', tool: 'run_command' });
		expect(pending).toEqual({ status: 'pending', command: 'git push', reason: 'git のプッシュ' });
		expect(commandApprovalEventText(pending!)).toBe('⚠️ コマンドの承認待ち: git のプッシュ');
		expect(commandApprovalEventText(toCloudCommandApprovalEvent({ requestSeq: 4, status: 'approved' })!)).toBe('✅ コマンドの実行を許可');
		expect(commandApprovalEventText(toCloudCommandApprovalEvent({ requestSeq: 4, status: 'denied', feedback: '不要' })!)).toBe('⛔ コマンドの実行を拒否: 不要');
		expect(toCloudCommandApprovalEvent({ status: 'weird' })).toBeNull();
	});
});

describe('getCloudCommandApproval', () => {
	const realFetch = global.fetch;
	afterEach(() => { global.fetch = realFetch; });
	const respond = (status: number, body: unknown) => {
		global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) })) as unknown as typeof fetch;
	};
	const auth = { accessToken: 'jwt-token' } as never;

	it('returns the waiting command', async () => {
		respond(200, { approval: { requestSeq: 5, command: 'git push', reason: 'git のプッシュ' } });
		const { getCloudCommandApproval } = require('../divisionCloud');
		expect(await getCloudCommandApproval(auth, 's1')).toMatchObject({ requestSeq: 5, command: 'git push' });
	});

	it('treats a server without the endpoint (404) as nothing waiting', async () => {
		respond(404, { error: 'Not found' });
		const { getCloudCommandApproval } = require('../divisionCloud');
		expect(await getCloudCommandApproval(auth, 's1')).toBeNull();
	});
});
