// Orchestra (IDE) の common/harnessView.ts と同じ解釈と判定。片方を変えたら、もう片方も合わせる。

export type HarnessTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';
export type HarnessBadge = { tone: HarnessTone; text: string };
export type HarnessTaskState = 'pending' | 'in_progress' | 'verifying' | 'completed' | 'blocked' | 'failed';

export type HarnessTask = {
	title: string;
	role: string | null;
	state: HarnessTaskState;
	skipped: boolean;
	stopReason: string | null;
	runId: string | null;
	attempts: number;
	elapsedMs: number | null;
	usd: number | null;
	tokens: number | null;
	verification: HarnessBadge;
	awaitingApproval: boolean;
};

export type HarnessBudget = { maxTokens: number | null; maxMinutes: number | null; maxUsd: number | null };
export type HarnessUsage = { tokens: number; usd: number; elapsedMs: number };

/** The policy in force, as defined in .division/harness.json. */
export type HarnessPolicy = {
	/** null: worked out by the IDE, which does not compute the hash. */
	hash: string | null;
	error: string | null;
	networkMode: 'deny' | 'allow';
	allowlist: string[];
	protectedPaths: string[];
	gates: number;
	budget: HarnessBudget;
	warnings: string[];
};

export type HarnessOverview = {
	harnessVersion: string;
	status: string;
	usage: HarnessUsage;
	tasks: HarnessTask[];
	gates: { passed: number; total: number; regressions: number };
	approvals: number;
	refusals: { at: string; operation: string; rule: string; reason: string }[];
	policy: HarnessPolicy | null;
	policyMessage: string | null;
};

export type HarnessTimelineItem = { kind: string; title: string; at: string; durationMs: number | null; code: string | null; text: string | null; badges: HarnessBadge[] };
export type HarnessGateResult = { gate: string; command: string; required: boolean; exitCode: number | null; passed: boolean; durationMs: number; report: string; newFailures: string[] };

export type HarnessRun = {
	runId: string;
	title: string;
	inProgress: boolean;
	stopReason: string | null;
	compactions: number;
	reinjected: boolean;
	timeline: HarnessTimelineItem[];
	/** null: no final check took place. */
	verificationStatus: string | null;
	/** The run was kept from completing because the network boundary could not be confirmed (FR-027). */
	networkUnconfirmed: boolean;
	gates: HarnessGateResult[];
	regressions: string[];
	integration: { status: string; conflicts: { path: string; tasks: number[] }[] } | null;
	model: string | null;
	configHash: string | null;
	recordSaved: boolean;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Obj : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const text = (v: unknown): string => typeof v === 'string' ? v : '';
const textOrNull = (v: unknown): string | null => text(v) || null;
const numberOrNull = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const strings = (v: unknown): string[] => list(v).filter((s): s is string => typeof s === 'string');

const TONES: readonly string[] = ['success', 'warning', 'error', 'info', 'neutral'];
const STATES: readonly string[] = ['pending', 'in_progress', 'verifying', 'completed', 'blocked', 'failed'];

const badgeOf = (v: unknown): HarnessBadge => {
	const b = obj(v);
	return { tone: TONES.includes(text(b.tone)) ? b.tone as HarnessTone : 'neutral', text: text(b.text) };
};

const policyOf = (v: unknown): HarnessPolicy | null => {
	if (!v || typeof v !== 'object') { return null; }
	const c = obj(v), network = obj(c.network), budget = obj(c.budget);
	return {
		hash: textOrNull(c.hash),
		error: textOrNull(c.error),
		networkMode: network.mode === 'allow' ? 'allow' : 'deny',
		allowlist: strings(network.allowlist),
		protectedPaths: strings(c.protectedPaths),
		gates: numberOrNull(c.gates) ?? 0,
		budget: { maxTokens: numberOrNull(budget.maxTokens), maxMinutes: numberOrNull(budget.maxMinutes), maxUsd: numberOrNull(budget.maxUsd) },
		warnings: strings(c.warnings),
	};
};

/** null: the answer is not a harness overview (an older server). */
export const parseHarnessOverview = (raw: unknown): HarnessOverview | null => {
	const o = obj(raw);
	if (!Array.isArray(o.tasks)) { return null; }
	const usage = obj(o.usage), gates = obj(o.gates);
	return {
		harnessVersion: text(o.harnessVersion),
		status: text(o.status),
		usage: {
			tokens: (numberOrNull(usage.inputTokens) ?? 0) + (numberOrNull(usage.outputTokens) ?? 0),
			usd: numberOrNull(usage.usd) ?? 0,
			elapsedMs: numberOrNull(usage.elapsedMs) ?? 0,
		},
		tasks: o.tasks.map((v): HarnessTask => {
			const t = obj(v);
			return {
				title: text(t.title),
				role: textOrNull(t.role),
				state: STATES.includes(text(t.state)) ? t.state as HarnessTaskState : 'pending',
				skipped: t.skipped === true,
				stopReason: textOrNull(t.stopReason),
				runId: textOrNull(t.runId),
				attempts: numberOrNull(t.attempts) ?? 0,
				elapsedMs: numberOrNull(t.elapsedMs),
				usd: numberOrNull(t.usd),
				tokens: numberOrNull(t.tokens),
				verification: badgeOf(t.verification),
				awaitingApproval: t.awaitingApproval === true,
			};
		}),
		gates: { passed: numberOrNull(gates.passed) ?? 0, total: numberOrNull(gates.total) ?? 0, regressions: numberOrNull(gates.regressions) ?? 0 },
		approvals: list(o.approvals).length,
		refusals: list(o.refusals).map(v => {
			const r = obj(v);
			return { at: text(r.at), operation: text(r.operation), rule: text(r.rule), reason: text(r.reason) };
		}),
		policy: policyOf(o.config),
		policyMessage: textOrNull(o.configMessage),
	};
};

/** null: the session has no run yet. */
export const parseHarnessRun = (raw: unknown): HarnessRun | null => {
	const r = obj(obj(raw).run);
	if (!text(r.runId)) { return null; }
	const verification = obj(r.verification), compactions = obj(r.compactions), record = obj(r.record), model = obj(record.model);
	const integration = r.integration ? obj(r.integration) : null;
	return {
		runId: text(r.runId),
		title: text(r.title),
		inProgress: r.inProgress === true,
		stopReason: textOrNull(r.stopReason),
		compactions: numberOrNull(compactions.count) ?? 0,
		reinjected: compactions.reinjected === true,
		timeline: list(r.timeline).map(v => {
			const i = obj(v);
			return { kind: text(i.kind), title: text(i.title), at: text(i.at), durationMs: numberOrNull(i.durationMs), code: textOrNull(i.code), text: textOrNull(i.text), badges: list(i.badges).map(badgeOf) };
		}),
		verificationStatus: textOrNull(verification.status),
		networkUnconfirmed: verification.networkUnconfirmed === true,
		gates: list(verification.gates).map(v => {
			const g = obj(v);
			return {
				gate: text(g.gate), command: text(g.command), required: g.required !== false, exitCode: numberOrNull(g.exitCode),
				passed: g.passed === true, durationMs: numberOrNull(g.durationMs) ?? 0, report: text(g.report), newFailures: strings(g.newFailures),
			};
		}),
		regressions: strings(verification.regressions),
		integration: integration && {
			status: text(integration.status),
			conflicts: list(integration.conflicts).map(v => ({ path: text(obj(v).path), tasks: list(obj(v).tasks).filter((n): n is number => typeof n === 'number') })),
		},
		model: [text(model.name), text(model.version)].filter(Boolean).join(' · ') || null,
		configHash: textOrNull(record.config_hash),
		recordSaved: r.recordSaved === true,
	};
};

/** The state to show: work that could not be verified is never shown as completed (FR-088). */
export const shownState = (t: Pick<HarnessTask, 'state' | 'verification'>): HarnessTaskState | 'unverified' =>
	t.state === 'completed' && t.verification.tone === 'warning' ? 'unverified' : t.state;

export type CompletionBlocker = 'gate_failed' | 'regression' | 'approval' | 'unverified' | 'budget' | 'stopped';

/** Why the work does not count as complete (FR-088). Empty: nothing stands against it. */
export const completionBlockers = (o: Pick<HarnessOverview, 'tasks' | 'gates' | 'approvals'>): CompletionBlocker[] => {
	const out: CompletionBlocker[] = [];
	if (o.gates.passed < o.gates.total) { out.push('gate_failed'); }
	if (o.gates.regressions > 0) { out.push('regression'); }
	if (o.approvals > 0) { out.push('approval'); }
	// A finished check that could not confirm the work is the only one reported with a warning.
	if (o.tasks.some(t => t.verification.tone === 'warning')) { out.push('unverified'); }
	if (o.tasks.some(t => t.stopReason === 'budget_exceeded')) { out.push('budget'); }
	if (o.tasks.some(t => (t.state === 'blocked' || t.state === 'failed') && t.stopReason !== 'budget_exceeded' && !t.awaitingApproval)) { out.push('stopped'); }
	return out;
};

export type BudgetRow = {
	kind: 'usd' | 'tokens' | 'minutes';
	used: number;
	limit: number | null;
	/** 0 to 100; null without a limit. */
	percent: number | null;
	level: 'ok' | 'warning' | 'over';
};

export const BUDGET_WARNING_PERCENT = 80;

export const budgetRows = (usage: HarnessUsage, budget: HarnessBudget | null): BudgetRow[] => {
	const row = (kind: BudgetRow['kind'], used: number, limit: number | null): BudgetRow => {
		const percent = limit ? 100 * used / limit : null;
		return { kind, used, limit, percent: percent === null ? null : Math.min(100, percent), level: percent === null || percent < BUDGET_WARNING_PERCENT ? 'ok' : percent < 100 ? 'warning' : 'over' };
	};
	return [
		row('usd', usage.usd, budget?.maxUsd ?? null),
		row('tokens', usage.tokens, budget?.maxTokens ?? null),
		row('minutes', usage.elapsedMs / 60_000, budget?.maxMinutes ?? null),
	];
};

/** Whether the check that outside traffic is blocked succeeded for a run; the gates are judged before it. */
export const probeState = (run: Pick<HarnessRun, 'verificationStatus' | 'networkUnconfirmed' | 'gates'> | null): 'confirmed' | 'unconfirmed' | 'not_run' =>
	run?.verificationStatus === 'passed' ? 'confirmed' : run?.verificationStatus === 'unverified' && (run.networkUnconfirmed || run.gates.length) ? 'unconfirmed' : 'not_run';

/** `1h 02m`, `3m 05s`, `12s`. */
export const formatElapsed = (ms: number): string => {
	const s = Math.max(0, Math.round(ms / 1000));
	const two = (n: number) => String(n).padStart(2, '0');
	if (s < 60) { return `${s}s`; }
	return s < 3600 ? `${Math.floor(s / 60)}m ${two(s % 60)}s` : `${Math.floor(s / 3600)}h ${two(Math.floor(s % 3600 / 60))}m`;
};
