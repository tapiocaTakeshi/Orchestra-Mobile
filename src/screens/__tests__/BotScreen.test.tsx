/**
 * オーケストラボットの画面: 選んだモデルで送る、提案はボタンを押すまで実行しない、失敗したら送り直せる。
 */
import { act, create, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
	__esModule: true,
	default: { getItem: async (k: string) => mockStorage.get(k) ?? null, setItem: async (k: string, v: string) => { mockStorage.set(k, v); } },
}));
const mockAuth = { userId: 'u1', accessToken: 'a', refreshToken: 'r' };
jest.mock('../../state/DivisionAuthContext', () => ({ useDivisionAuth: () => ({ session: mockAuth }) }));
jest.mock('../../state/AppContext', () => ({ useApp: () => ({ client: null, connection: null, snapshot: null }) }));
jest.mock('../../components/BotSettingsSheet', () => ({ BotSettingsSheet: () => null }));
jest.mock('react-native', () => {
	const actual = jest.requireActual('react-native');
	const ReactActual = jest.requireActual('react');
	return { ...actual, TextInput: (props: object) => ReactActual.createElement('input-stub', props) };
});
jest.mock('../../components/ui', () => ({ ...jest.requireActual('../../components/ui'), useToast: () => ({ show: jest.fn() }) }));
const mockRequest = jest.fn();
const mockStop = jest.fn();
jest.mock('../../lib/divisionCloud', () => ({
	...jest.requireActual('../../lib/divisionCloud'),
	divisionApiRequest: (...args: unknown[]) => mockRequest(...args),
	stopCloudSession: (...args: unknown[]) => mockStop(...args),
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const { BotScreen } = require('../BotScreen') as typeof import('../BotScreen');
const { clearBotChat, setBotModel } = require('../../state/botChat') as typeof import('../../state/botChat');

let renderer: ReactTestRenderer;
const open = jest.fn();
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const button = (label: RegExp): ReactTestInstance =>
	renderer.root.findAll(n => label.test(String(n.props.accessibilityLabel ?? n.props.title ?? '')) && typeof n.props.onPress === 'function')[0];
const texts = () => JSON.stringify(renderer.toJSON());
const say = async (text: string) => {
	const input = renderer.root.findAll(n => (n.type as unknown) === 'input-stub')[0];
	await act(async () => { input.props.onChangeText(text); });
	await act(async () => { button(/^送信$/).props.onPress(); });
	await settle();
};

beforeEach(async () => {
	mockRequest.mockReset(); mockStop.mockReset(); open.mockReset();
	await act(async () => { renderer = create(<BotScreen onOpenPage={open} />); });
	await settle();
	await act(async () => { clearBotChat(); });
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it('設定で選んだモデルで送り、提案は押すまで実行しない。1 つの提案は 1 回だけ', async () => {
	await act(async () => { setBotModel('anthropic/claude-x'); });
	mockRequest.mockResolvedValue({ reply: '止めますか？', actions: [{ type: 'stop_cloud_agent', sessionId: 's1', sessionTitle: '調査' }], modelLabel: 'X' });
	await say('調査を止めて');
	expect(mockRequest.mock.calls[0][1]).toBe('/api/bot/chat');
	expect(mockRequest.mock.calls[0][2].body).toMatchObject({ model: 'anthropic/claude-x', messages: [{ role: 'user', content: '調査を止めて' }], context: { client: 'mobile' } });
	expect(mockStop).not.toHaveBeenCalled();

	await act(async () => { button(/「調査」を停止/).props.onPress(); });
	await settle();
	expect(mockStop).toHaveBeenCalledWith(mockAuth, 's1');
	expect(button(/「調査」を停止/)).toBeUndefined();
	await act(async () => { button(/会話を開く/).props.onPress(); });
	expect(open).toHaveBeenCalledWith('cloud', { cloudSessionId: 's1' });
});

it('自動ならモデルを送らない。失敗したら理由を出し、同じ質問を送り直せる', async () => {
	await act(async () => { setBotModel(''); });
	mockRequest.mockRejectedValueOnce(new Error('通信エラー'));
	await say('使い方は？');
	expect(mockRequest.mock.calls[0][2].body).not.toHaveProperty('model');
	expect(texts()).toContain('通信エラー');
	mockRequest.mockResolvedValueOnce({ reply: 'こうです', actions: [], modelLabel: '' });
	await act(async () => { button(/もう一度送る/).props.onPress(); });
	await settle();
	expect(mockRequest.mock.calls[1][2].body.messages).toEqual([{ role: 'user', content: '使い方は？' }]);
	expect(texts()).not.toContain('通信エラー');
	expect(texts()).toContain('こうです');
});
