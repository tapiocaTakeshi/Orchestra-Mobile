/**
 * ハーネスの画面。
 *   - CommandApprovalSheet … 承認 (SC-07)。全項目を最後まで表示するまで、許可も拒否もできない
 *   - HarnessMonitorSheet  … 実行監視 (SC-08)。接続とホストの状態、予算、run、検証ゲート、軌跡
 * 判定は lib/harnessMonitor.ts と lib/harnessView.ts にある。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CloudCommandApproval, CloudSession, cloudErrorText, isActive } from '../lib/divisionCloud';
import type { DivisionSession } from '../lib/divisionAuth';
import { fetchHarness } from '../lib/divisionHarness';
import { ApprovalGate, Connection, HostState, approvalGate, approvalKey, connectionOf, reachedEnd } from '../lib/harnessMonitor';
import {
	BudgetRow,
	CompletionBlocker,
	HarnessOverview,
	HarnessRun,
	HarnessTaskState,
	HarnessTone,
	budgetRows,
	completionBlockers,
	formatElapsed,
	probeState, shownState,
} from '../lib/harnessView';
import { MIN_TOUCH, colors, fontSize, radius, spacing } from '../theme';
import { Button, Card, ErrorBanner, Input, Loading, Muted, Row, SectionTitle, Sheet, StatusBadge, confirmAction } from './ui';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
const HARNESS_POLL_MS = 5_000;

/** セッションのポーリングの結果。接続の表示はここから決める */
export type SyncInfo = { lastSyncAt: number | null; failed: boolean; syncing: boolean };

const useConnection = (sync: SyncInfo, active: boolean): Connection => {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, []);
	return connectionOf({ ...sync, active, now: Math.max(now, sync.lastSyncAt ?? 0) });
};

const HOST_LABELS: Record<HostState, string> = { running: '実行中', stopped: '停止', unknown: '不明' };
const LINK_LABELS: Record<Connection['link'], { label: string; color: string }> = {
	connected: { label: '接続中', color: colors.success },
	syncing: { label: '同期中', color: colors.warning },
	disconnected: { label: '切断', color: colors.danger },
};

const Field = ({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) => (
	<View style={styles.field}>
		<Text style={styles.fieldLabel}>{label}</Text>
		<Text selectable style={mono ? styles.code : styles.value}>{children}</Text>
	</View>
);

const ConnectionCard = ({ connection }: { connection: Connection }) => {
	const link = LINK_LABELS[connection.link];
	return (
		<Card style={styles.card}>
			<Row style={styles.spread}>
				<StatusBadge label={link.label} color={link.color} />
				<Muted>{connection.ageMs === null ? 'まだ同期していません' : `最終更新 ${formatElapsed(connection.ageMs)} 前 (基準 10 秒以内)`}</Muted>
			</Row>
			<Text style={styles.value}>ホストの状態: {HOST_LABELS[connection.host]}</Text>
			{connection.host === 'unknown' && connection.lastKnown ? (
				<Muted>最後に分かった状態は「{HOST_LABELS[connection.lastKnown]}」です。切断中もホスト側の実行は続いていることがあります。</Muted>
			) : null}
		</Card>
	);
};

// ---------------------------------------------------------------------------
// 承認 (SC-07)
// ---------------------------------------------------------------------------

const RISK: Record<'high' | 'medium' | 'unknown', { label: string; color: string }> = {
	high: { label: '高', color: colors.danger },
	medium: { label: '中', color: colors.warning },
	unknown: { label: '不明 (サーバーが返していません)', color: colors.warning },
};

const GATE_TEXT: Record<Exclude<ApprovalGate['reason'], null>, string> = {
	sending: '送信しています…',
	offline: 'いまの要求を確認できていないため決定できません。接続して読み直すと操作できます。',
	unread: '最後まで表示すると、許可・拒否を選べます。',
	no_hash: 'この要求には内容のハッシュが無いため、許可できません。拒否だけできます。',
};

/** 要求が変わったら key で作り直すこと (読んだ印と入力を持ち越さない) */
export const CommandApprovalSheet = ({ command, sync, confirmed, busy, error, onAnswer, onClose }: {
	command: CloudCommandApproval;
	sync: SyncInfo;
	/** false: いま待っている要求を読み直しているか、読めなかった */
	confirmed: boolean;
	busy: 'approve' | 'deny' | null;
	error: string | null;
	onAnswer: (action: 'approve' | 'deny', feedback: string) => void;
	onClose: () => void;
}) => {
	const [feedback, setFeedback] = useState('');
	const [seenKey, setSeenKey] = useState<string | null>(null);
	const size = useRef({ offset: 0, viewport: 0, content: 0 });
	const measure = (next: Partial<typeof size.current>) => {
		size.current = { ...size.current, ...next };
		if (reachedEnd(size.current)) setSeenKey(approvalKey(command));
	};
	const connection = useConnection(sync, true);
	const gate = approvalGate({ approval: command, seenKey, connected: confirmed && connection.link === 'connected', sending: !!busy });
	const risk = RISK[command.risk ?? 'unknown'];
	const extra = command.params.filter(p => !(p.name === 'command' && p.value === command.command));

	return (
		<Sheet title='コマンドの承認' eyebrow={command.role ?? command.tool} onClose={onClose}>
			<ScrollView
				style={styles.flex}
				contentContainerStyle={styles.content}
				keyboardShouldPersistTaps='handled'
				scrollEventThrottle={16}
				onLayout={e => measure({ viewport: e.nativeEvent.layout.height })}
				onContentSizeChange={(_, height) => measure({ content: height })}
				onScroll={e => measure({ offset: e.nativeEvent.contentOffset.y })}
			>
				<StatusBadge label={`危険度: ${risk.label}`} color={risk.color} />
				<Field label='コマンド全文' mono>{command.command}</Field>
				{extra.map((p, i) => <Field key={i} label={`パラメーター: ${p.name}`} mono>{p.value}</Field>)}
				<Field label='対象パス' mono={command.paths.length > 0}>{command.paths.length ? command.paths.join('\n') : '特定できるパスはありません'}</Field>
				<Field label='接続先'>{command.hosts.length ? command.hosts.map(h => (h === '?' ? '特定できない接続先' : h)).join('\n') : '検出されませんでした'}</Field>
				<Field label='予想される結果'>{command.expectedResult || 'サーバーが返していません'}</Field>
				<Field label='承認が必要な理由'>{command.reason || 'サーバーが返していません'}</Field>
				<Field label='許可の範囲'>このコマンドの 1 回の実行だけです。別の要求には使えません。</Field>
				<Field label='拒否した場合'>実行せず、下に書いた理由をエージェントに伝えて作業を続けます。</Field>
				<Field label='ツール / 承認 ID' mono>{`${command.tool} / ${command.approvalId ?? `#${command.requestSeq}`}`}</Field>
				<Field label='要求内容のハッシュ' mono>{command.requestHash ?? 'なし'}</Field>
			</ScrollView>
			<View style={styles.footer}>
				<Input
					value={feedback}
					onChangeText={setFeedback}
					editable={!busy}
					placeholder='任意: 拒否する理由や、代わりにしてほしいこと'
					accessibilityLabel='拒否の理由'
				/>
				{error ? <ErrorBanner message={error} style={styles.banner} /> : null}
				{gate.reason ? <Text accessibilityLiveRegion='polite' style={styles.gate}>{GATE_TEXT[gate.reason]}</Text> : null}
				<Row style={styles.actions}>
					<Button title='拒否' icon='x' variant='secondary' loading={busy === 'deny'} disabled={!gate.canDeny} onPress={() => onAnswer('deny', feedback)} style={styles.flex} />
					<Button title='許可して実行' icon='check' loading={busy === 'approve'} disabled={!gate.canApprove} onPress={() => onAnswer('approve', '')} style={styles.flex} />
				</Row>
			</View>
		</Sheet>
	);
};

// ---------------------------------------------------------------------------
// 実行監視 (SC-08)
// ---------------------------------------------------------------------------

const TONE_COLORS: Record<HarnessTone, string> = {
	success: colors.success, warning: colors.warning, error: colors.danger, info: colors.running, neutral: colors.fgFaint,
};
const STATE_LABELS: Record<HarnessTaskState | 'unverified', { label: string; color: string }> = {
	pending: { label: '未着手', color: colors.fgFaint },
	in_progress: { label: '実行中', color: colors.running },
	verifying: { label: '検証中', color: colors.running },
	completed: { label: '完了', color: colors.success },
	unverified: { label: '未検証', color: colors.warning },
	blocked: { label: '停止 (要対応)', color: colors.warning },
	failed: { label: '失敗', color: colors.danger },
};
const BLOCKERS: Record<CompletionBlocker, string> = {
	gate_failed: '必須の検証ゲートを通過していません',
	regression: '以前は成功していたテストが失敗しています (回帰)',
	approval: '承認待ちの要求があります',
	unverified: '検証できていない run があります (unverified)',
	budget: '予算の上限に達して中断しました',
	stopped: '止まっているか失敗したタスクがあります',
};
const PROBES: Record<ReturnType<typeof probeState>, string> = {
	confirmed: '確認済み', unconfirmed: '未確認 (完了として扱いません)', not_run: '未実行',
};
const BUDGET_LABELS: Record<BudgetRow['kind'], string> = { usd: '費用 (推定)', tokens: 'トークン', minutes: '時間 (分)' };

const usd = (n: number): string => `$${n.toFixed(2)}`;
const amount = (kind: BudgetRow['kind'], n: number): string => (kind === 'usd' ? usd(n) : kind === 'tokens' ? n.toLocaleString() : n.toFixed(1));

const BudgetView = ({ row }: { row: BudgetRow }) => (
	<View style={styles.field}>
		<Row style={styles.spread}>
			<Text style={styles.fieldLabel}>{BUDGET_LABELS[row.kind]}</Text>
			<Text style={styles.value}>{amount(row.kind, row.used)} / {row.limit === null ? '上限なし' : amount(row.kind, row.limit)}</Text>
		</Row>
		{row.percent !== null ? (
			<View style={styles.track}>
				<View style={[styles.bar, { width: `${row.percent}%`, backgroundColor: row.level === 'ok' ? colors.running : row.level === 'warning' ? colors.warning : colors.danger }]} />
			</View>
		) : null}
	</View>
);

export const HarnessMonitorSheet = ({ auth, session, sync, foreground, acting, onStop, onResume, onShowChanges, onShowApproval, onClose }: {
	auth: DivisionSession;
	session: CloudSession;
	sync: SyncInfo;
	foreground: boolean;
	acting: boolean;
	onStop: () => void;
	onResume: () => void;
	onShowChanges: () => void;
	onShowApproval: () => void;
	onClose: () => void;
}) => {
	const active = isActive(session.status);
	const awaiting = session.status === 'awaiting_approval';
	const connection = useConnection(sync, active || awaiting);
	const online = connection.link === 'connected';
	const [data, setData] = useState<{ overview: HarnessOverview; run: HarnessRun | null } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [runId, setRunId] = useState<string | undefined>(undefined);
	const latest = useRef(0);

	const load = useCallback(async () => {
		const request = ++latest.current;
		setLoading(true);
		try {
			const next = await fetchHarness(auth, session.id, runId);
			if (request !== latest.current) return;
			setData(next);
			setError(null);
		} catch (e) {
			if (request === latest.current) setError(cloudErrorText(e));
		} finally {
			if (request === latest.current) setLoading(false);
		}
	}, [auth, session.id, runId]);

	useEffect(() => {
		if (!foreground) return;
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const tick = async () => {
			await load();
			if (!cancelled && active) timer = setTimeout(() => { void tick(); }, HARNESS_POLL_MS);
		};
		void tick();
		return () => { cancelled = true; latest.current++; if (timer) clearTimeout(timer); };
	}, [foreground, load, active, session.status]);

	const stop = async () => {
		const ok = await confirmAction({
			title: '実行を止めますか？',
			message: '状態を保存して止めます。差分は残り、あとで「再開」できます。',
			confirmLabel: '保存して止める',
			destructive: true,
		});
		if (ok) onStop();
	};

	const overview = data?.overview ?? null;
	const run = data?.run ?? null;
	const blockers = overview ? completionBlockers(overview) : [];
	const budgets = overview ? budgetRows(overview.usage, overview.policy?.budget ?? null) : [];
	const alerts = budgets.filter(b => b.level !== 'ok');
	const resumable = session.status === 'failed' || session.status === 'cancelled';

	return (
		<Sheet
			title='実行監視'
			eyebrow={session.title}
			onClose={onClose}
			headerRight={<Button title='更新' icon='refresh-cw' variant='ghost' size='sm' loading={loading && !!data} onPress={() => void load()} />}
		>
			<ScrollView style={styles.flex} contentContainerStyle={styles.content}>
				<ConnectionCard connection={connection} />

				{awaiting ? (
					<Card style={styles.card}>
						<StatusBadge label='承認待ちの要求があります' color={colors.warning} />
						<Muted>ここからは承認できません。内容をすべて表示してから判断します。</Muted>
						<Button title='承認カードへ移動' icon='shield' variant='secondary' onPress={onShowApproval} />
					</Card>
				) : null}

				{active || awaiting || resumable ? (
					<View style={styles.field}>
						{resumable
							? <Button title='再開' icon='play' loading={acting} disabled={acting || !online} onPress={onResume} />
							: <Button title='一時停止・中断' icon='pause' variant='secondary' loading={acting} disabled={acting || !online} onPress={() => void stop()} />}
						<Muted>{online ? '止めると状態を保存します。再開すると続きから実行します。' : '切断中は操作できません。'}</Muted>
					</View>
				) : null}

				{error ? <ErrorBanner message={error} onRetry={() => void load()} style={styles.banner} /> : null}
				{!data && !error ? <Loading label='ハーネスの状態を読み込んでいます…' /> : null}

				{overview ? (
					<>
						{!online || error ? <Muted>以下は最後に取得できた内容です。</Muted> : null}
						{alerts.length ? <ErrorBanner tone='warning' message={`予算の 80% 以上を使いました: ${alerts.map(a => BUDGET_LABELS[a.kind]).join('、')}。上限を超えると安全に中断します。`} style={styles.banner} /> : null}
						{blockers.length ? <ErrorBanner tone='warning' message={`完了とは扱えません。\n${blockers.map(b => `・${BLOCKERS[b]}`).join('\n')}`} style={styles.banner} /> : null}

						<SectionTitle>予算</SectionTitle>
						{budgets.map(row => <BudgetView key={row.kind} row={row} />)}

						<SectionTitle>実行</SectionTitle>
						<Muted>必須ゲート {overview.gates.passed} / {overview.gates.total} 通過 · 事前拒否 {overview.refusals.length} 件</Muted>
						{overview.tasks.length === 0 ? <Muted>まだ実行はありません。</Muted> : null}
						{overview.tasks.map((task, i) => {
							const selected = !!task.runId && task.runId === run?.runId;
							return (
								<Pressable
									key={i}
									accessibilityRole='button'
									accessibilityState={{ selected, disabled: !task.runId }}
									disabled={!task.runId}
									onPress={() => setRunId(task.runId ?? undefined)}
									style={({ pressed }) => [styles.task, (selected || pressed) && styles.taskActive]}
								>
									<Text style={styles.value}>{task.title}</Text>
									<Row style={styles.wrap}>
										<StatusBadge label={task.skipped ? '省略' : STATE_LABELS[shownState(task)].label} color={STATE_LABELS[shownState(task)].color} />
										{task.verification.text ? <StatusBadge label={task.verification.text} color={TONE_COLORS[task.verification.tone]} /> : null}
									</Row>
									<Muted>
										{[task.role, task.elapsedMs === null ? null : formatElapsed(task.elapsedMs), task.usd === null ? null : `推定 ${usd(task.usd)}`, task.tokens === null ? null : `${task.tokens.toLocaleString()} トークン`].filter(Boolean).join(' · ')}
									</Muted>
								</Pressable>
							);
						})}

						<Button title='ファイルごとの差分を見る' icon='git-commit' variant='secondary' onPress={onShowChanges} />
					</>
				) : null}

				{run ? (
					<>
						<SectionTitle>検証ゲート: {run.title}</SectionTitle>
						<Muted>外部通信の遮断の確認: {PROBES[probeState(run)]}</Muted>
						{run.gates.length === 0 ? <Muted>検証ゲートの結果はまだありません。</Muted> : null}
						{run.gates.map((gate, i) => (
							<Card key={i} style={styles.card}>
								<StatusBadge
									label={`${gate.gate} (${gate.required ? '必須' : '任意'}) · ${gate.passed ? '通過' : '不通過'} · exit ${gate.exitCode ?? '不明'} · ${formatElapsed(gate.durationMs)}`}
									color={gate.passed ? colors.success : colors.danger}
								/>
								<Text selectable style={styles.code}>{gate.command}</Text>
								{gate.report ? <Text selectable style={styles.code}>{gate.report}</Text> : null}
							</Card>
						))}
						{run.regressions.length ? <Field label='回帰' mono>{run.regressions.join('\n')}</Field> : null}
						{run.integration?.conflicts.length ? <Field label='統合できない競合' mono>{run.integration.conflicts.map(c => c.path).join('\n')}</Field> : null}

						<SectionTitle>軌跡</SectionTitle>
						<Muted>圧縮 {run.compactions} 回{run.compactions ? ` · 固定制約の再注入: ${run.reinjected ? '済み' : '未確認'}` : ''}</Muted>
						{run.timeline.map((item, i) => (
							<View key={i} style={styles.event}>
								<Text style={styles.value}>{item.title}</Text>
								{item.code ? <Text selectable style={styles.code}>{item.code}</Text> : null}
								{item.text ? <Muted>{item.text}</Muted> : null}
								<Row style={styles.wrap}>{item.badges.map((b, j) => <StatusBadge key={j} label={b.text} color={TONE_COLORS[b.tone]} />)}</Row>
							</View>
						))}

						<SectionTitle>Run Record</SectionTitle>
						<Field label='run_id (IDE と共通)' mono>{run.runId}</Field>
						<Field label='モデル'>{run.model ?? '記録なし'}</Field>
						<Field label='ハーネス版'>{overview?.harnessVersion || '記録なし'}</Field>
						<Field label='config_hash' mono>{run.configHash ?? '記録なし'}</Field>
						<Field label='保存'>{run.recordSaved ? '保存済み' : run.inProgress ? '実行中 (終了時に保存)' : '保存を確認できません'}</Field>
					</>
				) : null}
			</ScrollView>
		</Sheet>
	);
};

const styles = StyleSheet.create({
	flex: { flex: 1 },
	content: { padding: spacing.lg, gap: spacing.md },
	card: { gap: spacing.sm },
	spread: { justifyContent: 'space-between', flexWrap: 'wrap' },
	wrap: { flexWrap: 'wrap', gap: spacing.sm },
	field: { gap: spacing.xs },
	fieldLabel: { color: colors.fgMuted, fontSize: fontSize.xs },
	value: { color: colors.fg, fontSize: fontSize.sm },
	code: { color: colors.fgStrong, fontFamily: MONO, fontSize: fontSize.xs, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.bgSunken },
	banner: { marginHorizontal: 0 },
	footer: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	gate: { color: colors.warningText, fontSize: fontSize.xs },
	actions: { gap: spacing.sm },
	track: { height: spacing.xs, borderRadius: radius.pill, backgroundColor: colors.bgHover, overflow: 'hidden' },
	bar: { height: spacing.xs },
	task: { minHeight: MIN_TOUCH, padding: spacing.md, gap: spacing.xs, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
	taskActive: { backgroundColor: colors.bgHover },
	event: { gap: spacing.xs, paddingLeft: spacing.md, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
});
