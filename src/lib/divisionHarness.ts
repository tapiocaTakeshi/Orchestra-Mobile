/**
 * Division のハーネスの状態と Run Record (GET /api/cloud-sessions/:id/harness)。IDE の SC-06 と同じものを読む (FR-100)。
 */

import type { DivisionSession } from './divisionAuth';
import { CLOUD_TIMEOUTS, DivisionCloudError, divisionApiRequest } from './divisionCloud';
import { parseHarnessOverview, parseHarnessRun, type HarnessOverview, type HarnessRun } from './harnessView';

export const HARNESS_UNSUPPORTED = 'この Division サーバーはハーネスの表示に未対応です。';

const harnessPath = (id: string): string => `/api/cloud-sessions/${encodeURIComponent(id)}/harness`;

/** ハーネスの状態と、選んだ run (無ければ最新)。run がまだ無ければ run は null。 */
export const fetchHarness = async (session: DivisionSession, id: string, runId?: string): Promise<{ overview: HarnessOverview; run: HarnessRun | null }> => {
	try {
		const options = { timeoutMs: CLOUD_TIMEOUTS.changes };
		const [rawOverview, rawRun] = await Promise.all([
			divisionApiRequest<unknown>(session, `${harnessPath(id)}?config=1`, options),
			divisionApiRequest<unknown>(session, `${harnessPath(id)}/runs/${encodeURIComponent(runId ?? 'latest')}`, options),
		]);
		const overview = parseHarnessOverview(rawOverview);
		if (!overview) throw new DivisionCloudError(501, HARNESS_UNSUPPORTED);
		return { overview, run: parseHarnessRun(rawRun) };
	} catch (e) {
		if (e instanceof DivisionCloudError && e.status === 404) throw new DivisionCloudError(501, HARNESS_UNSUPPORTED);
		throw e;
	}
};
