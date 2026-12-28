/**
 * クラウドエージェントを単独のモデルで動かすときの、モデルの一覧。
 * Division API の GET /api/models (プロバイダーごとの登録モデル) から、エージェントとして動かせるものだけを並べる。
 */

import { DivisionSession } from './divisionAuth';
import { divisionApiRequest } from './divisionCloud';

export type CloudModel = {
	/** セッションの作成に送る値 ('<プロバイダー ID>/<モデル ID>') */
	value: string;
	modelId: string;
	label: string;
};

export type CloudModelGroup = { id: string; label: string; models: CloudModel[] };

/** 文章のモデルを持つプロバイダー (この順に並べる)。画像・動画・音声の専用プロバイダーなどは出さない。 */
const TEXT_API_TYPES = [
	'anthropic', 'openai', 'google', 'xai', 'deepseek', 'moonshot', 'perplexity', 'v0',
	'mistral', 'qwen', 'meta', 'cohere', 'local',
];

/** 文章のプロバイダーにも混ざっている、エージェントとしては動かせないモデル (画像・動画・音声・検索専用など)。 */
const NON_AGENT_MODEL = new RegExp([
	'image', 'imagine', 'banana', 'video', 'veo-', 'sora', 'omni', 'lyria',
	'tts', 'transcribe', 'audio', 'speech', 'whisper', 'realtime', '(^|-)live(-|$)',
	'embed', 'moderation', 'instruct', 'robotics', 'computer-use', 'deep-research', 'antigravity', 'multi-agent',
	'-search-', '^effort:',
].join('|'), 'i');

const DATE_SUFFIX = /-(\d{4}-\d{2}-\d{2}|\d{8})$/;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const records = (value: unknown): Record<string, unknown>[] =>
	Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object') : [];

/** 応答を選択肢にする。日付つきの版は、日付なしの同じモデルがあれば省く。モデルは新しい番号が上。 */
export const toCloudModelGroups = (raw: unknown): CloudModelGroup[] => {
	const providers = records((raw as { providers?: unknown } | null)?.providers)
		.map(p => ({ p, id: text(p.id), order: TEXT_API_TYPES.indexOf(text(p.apiType)) }))
		.filter(({ id, order }) => id && order >= 0)
		.sort((a, b) => a.order - b.order);
	return providers.map(({ p, id }) => {
		// billable: false は料金が未設定で、サーバーが起動を断るモデル (古いサーバーは返さない)
		const usable = records(p.models).filter(m => {
			const modelId = text(m.modelId);
			return modelId && m.billable !== false && !NON_AGENT_MODEL.test(modelId);
		});
		const ids = new Set(usable.map(m => text(m.modelId)));
		const models = usable
			.map(m => ({ value: `${id}/${text(m.modelId)}`, modelId: text(m.modelId), label: text(m.displayName) || text(m.modelId) }))
			.filter(m => !DATE_SUFFIX.test(m.modelId) || !ids.has(m.modelId.replace(DATE_SUFFIX, '')))
			.sort((a, b) => b.modelId.localeCompare(a.modelId, 'en', { numeric: true }));
		return { id, label: text(p.displayName) || text(p.name) || id, models };
	}).filter(g => g.models.length > 0);
};

export const listCloudModels = async (session: DivisionSession): Promise<CloudModelGroup[]> => {
	try {
		return toCloudModelGroups(await divisionApiRequest<unknown>(session, '/api/models'));
	} catch (e) {
		throw new Error(`モデルの一覧を取得できませんでした: ${e instanceof Error ? e.message : String(e)}`);
	}
};
