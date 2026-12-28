/** クラウドのモデル選び: 単独モデルを (入力ではなく) 一覧から選べること。 */

import React, { useState } from 'react';
import { act, create, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockRequest = jest.fn();
jest.mock('../../lib/divisionCloud', () => ({
	...jest.requireActual('../../lib/divisionCloud'),
	divisionApiRequest: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock('../CloudProjectPicker', () => ({}));

import type { CloudModelSelection } from '../../lib/divisionCloud';
import { toCloudModelGroups } from '../../lib/divisionModels';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CloudModelPicker } = require('../CloudModelPicker') as typeof import('../CloudModelPicker');

const m = (modelId: string, over: object = {}) => ({ modelId, displayName: modelId, ...over });
const response = {
	providers: [
		{ id: 'elevenlabs', displayName: 'ElevenLabs', apiType: 'elevenlabs', models: [m('eleven_v3')] },
		{ id: 'typesafe', displayName: 'TypeSafe AI', apiType: 'typesafe', models: [m('jev-latest')] },
		{ id: 'openai', displayName: 'OpenAI', apiType: 'openai', models: [
			m('gpt-5'), m('gpt-5-2025-08-07'), m('gpt-5.10'), m('gpt-5.2'), m('o3-2025-04-16'),
			m('gpt-image-2'), m('gpt-4o-mini-tts'), m('gpt-live-1'), m('gpt-unpriced', { billable: false }),
		] },
		{ id: 'anthropic', displayName: 'Anthropic', apiType: 'anthropic', models: [m('claude-opus-5', { displayName: 'Claude Opus 5', billable: true })] },
		{ id: 'google', displayName: 'Gemini', apiType: 'google', models: [m('veo-3.1-generate-preview')] },
	],
};

const auth = { userId: 'u1', email: '', accessToken: 'a', refreshToken: 'r' };
const projects = { projects: [], source: 'division' as const, loading: false, error: null, reload: jest.fn() };

let selection: CloudModelSelection;
const Harness = ({ initial }: { initial: CloudModelSelection }) => {
	const [value, setValue] = useState(initial);
	selection = value;
	return <CloudModelPicker auth={auth} projects={projects} value={value} onChange={setValue} />;
};
const mount = async (initial: CloudModelSelection): Promise<ReactTestRenderer> => {
	let renderer!: ReactTestRenderer;
	await act(async () => { renderer = create(<Harness initial={initial} />); });
	return renderer;
};
const byLabel = (r: ReactTestRenderer, prefix: string): ReactTestInstance[] =>
	r.root.findAll(n => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith(prefix), { deep: false });
const press = (n: ReactTestInstance) => act(async () => { n.props.onPress(); });

beforeEach(() => { mockRequest.mockReset().mockResolvedValue(response); });

it('エージェントとして動かせるモデルだけを、プロバイダーごとに新しい順で並べる', () => {
	expect(toCloudModelGroups(response).map(g => [g.id, g.models.map(x => x.value)])).toEqual([
		['anthropic', ['anthropic/claude-opus-5']],
		['openai', ['openai/o3-2025-04-16', 'openai/gpt-5.10', 'openai/gpt-5.2', 'openai/gpt-5']],
	]);
	expect(toCloudModelGroups(null)).toEqual([]);
	expect(toCloudModelGroups({ providers: [null, { id: 'openai', apiType: 'openai' }] })).toEqual([]);
});

it('プロバイダーを開いてモデルを選ぶと provider/model が入る', async () => {
	const r = await mount({ mode: 'default', model: '', projectId: 'p1' });
	expect(mockRequest).toHaveBeenCalledWith(auth, '/api/models');
	expect(byLabel(r, 'モデル Claude Opus 5')).toHaveLength(0);
	await press(byLabel(r, 'Anthropic のモデル')[0]);
	await press(byLabel(r, 'モデル Claude Opus 5')[0]);
	expect(selection).toEqual({ mode: 'custom', model: 'anthropic/claude-opus-5', projectId: 'p1' });
	expect(byLabel(r, 'モデル Claude Opus 5')[0].props.accessibilityState).toEqual({ selected: true });
});

it('前回のモデルのプロバイダーは開いておき、一覧に無いモデルも見えるようにする', async () => {
	const listed = await mount({ mode: 'custom', model: 'openai/gpt-5.2', projectId: '' });
	expect(byLabel(listed, 'モデル gpt-5.2')[0].props.accessibilityState).toEqual({ selected: true });
	const gone = await mount({ mode: 'custom', model: 'openai/gone', projectId: '' });
	expect(byLabel(gone, 'モデル gone')[0].props.accessibilityState).toEqual({ selected: true });
});

it('読み込めなければ再試行できる', async () => {
	mockRequest.mockRejectedValueOnce(new Error('HTTP 500'));
	const r = await mount({ mode: 'default', model: '', projectId: '' });
	const banner = r.root.findAll(n => typeof n.props.onRetry === 'function')[0];
	expect(banner.props.message).toContain('HTTP 500');
	await act(async () => { banner.props.onRetry(); });
	expect(byLabel(r, 'OpenAI のモデル')).toHaveLength(1);
});
