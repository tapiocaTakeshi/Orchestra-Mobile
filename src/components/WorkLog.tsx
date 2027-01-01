/**
 * 途中の作業 (思考・ツール) の表示。会話には 1 行だけ出し、押すと下からのシートで詳しく見る。
 * 中身の組み立ては lib/workLog.ts。クラウドと PC のチャットの両方で使う。
 */

import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AiLoading } from './AiLoading';
import { BottomSheet } from './BottomSheet';
import { Markdown } from './Markdown';
import { Icon, IconName, Muted } from './ui';
import { outputPreview, siteLabel } from '../lib/divisionCloud';
import { durationText } from '../lib/format';
import { WorkEntry, workSummary } from '../lib/workLog';
import { colors, fontSize, MIN_TOUCH, radius, spacing } from '../theme';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

/** since からの経過時間を 1 秒ごとに数える。since が無い・読めないときは null。 */
const useElapsed = (since: string | undefined): string | null => {
	const started = Date.parse(since ?? '');
	const counting = !Number.isNaN(started);
	const [, setTick] = useState(0);
	useEffect(() => {
		if (!counting) return;
		const timer = setInterval(() => setTick(t => t + 1), 1000);
		return () => clearInterval(timer);
	}, [counting]);
	return counting ? durationText(Math.max(0, Date.now() - started)) : null;
};

/** 会話の中の、押すと詳細が開く 1 行。 */
export const DetailRow = ({ icon, live, label, detail, failed = 0, since, onPress }: {
	icon?: IconName;
	/** いま動いている (アイコンの代わりにアニメーションを出す) */
	live?: boolean;
	label: string;
	detail?: string;
	failed?: number;
	/** 経過時間を出すときの起点 */
	since?: string;
	onPress: () => void;
}) => {
	const elapsed = useElapsed(since);
	return (
		<Pressable
			accessibilityRole='button'
			accessibilityLabel={`${label}${detail ? `、${detail}` : ''}${failed > 0 ? `、${failed} 件失敗` : ''}`}
			accessibilityHint='詳細を開く'
			onPress={onPress}
			style={({ pressed }) => [styles.row, pressed && styles.pressed]}
		>
			<View style={styles.rowIcon}>
				{live ? <AiLoading size={18} /> : <Icon name={icon ?? 'activity'} size={14} color={failed > 0 ? colors.danger : colors.fgFaint} />}
			</View>
			<Text style={[styles.rowLabel, live && styles.rowLabelLive]} numberOfLines={1}>{label}</Text>
			{elapsed ? <Text style={styles.rowTime}>{elapsed}</Text> : null}
			<Text style={styles.rowDetail} numberOfLines={1}>{detail}</Text>
			{failed > 0 ? <Text style={styles.rowFailed}>{failed} 失敗</Text> : null}
			<Icon name='chevron-right' size={14} color={colors.fgFaint} />
		</Pressable>
	);
};

export const WorkRow = ({ entries, live = false, ms = null, since, onPress }: {
	entries: WorkEntry[];
	live?: boolean;
	/** かかった時間 (終わったもの) */
	ms?: number | null;
	since?: string;
	onPress: () => void;
}) => {
	const { label, detail, failed } = workSummary(entries, live, ms);
	return <DetailRow icon={entries.some(e => e.kind === 'tool') ? 'tool' : 'message-circle'} live={live} label={label} detail={detail} failed={failed} since={live ? since : undefined} onPress={onPress} />;
};

/** ツール 1 回分。押すと出力を全部開く。失敗したときは、開かなくても出力の 1 行目を出す。 */
const ToolEntry = ({ entry, initiallyOpen }: { entry: Extract<WorkEntry, { kind: 'tool' }>; initiallyOpen: boolean }) => {
	const [open, setOpen] = useState(initiallyOpen);
	const { name, arg, output, ok, running, durationMs } = entry;
	const preview = outputPreview(output);
	return (
		<Pressable
			accessibilityRole='button'
			accessibilityState={{ expanded: open }}
			accessibilityLabel={`ツール ${name}${arg ? ` ${arg}` : ''}。${running ? '実行中。' : ok ? '' : '失敗。'}${open ? '出力を閉じる' : '出力を見る'}`}
			onPress={() => setOpen(v => !v)}
			style={({ pressed }) => [styles.tool, pressed && styles.pressed]}
		>
			<View style={styles.toolHead}>
				{running ? <AiLoading size={15} /> : <Icon name={ok ? 'check' : 'x'} size={14} color={ok ? colors.fgFaint : colors.danger} />}
				<Text style={styles.toolCall} numberOfLines={open ? undefined : 1}>
					<Text style={!ok && styles.failedText}>{name}</Text>
					{arg ? <Text style={styles.faint}> {arg}</Text> : null}
				</Text>
				{durationMs !== undefined ? <Text style={styles.rowTime}>{durationText(durationMs)}</Text> : null}
			</View>
			{open ? (
				<View style={styles.output}>
					<Text selectable style={[styles.mono, !ok && styles.failedText]}>{output || (running ? '実行しています…' : '(出力なし)')}</Text>
				</View>
			) : preview.first ? (
				<Text style={[styles.mono, styles.preview, !ok && styles.failedText]} numberOfLines={1}>{preview.first}</Text>
			) : null}
		</Pressable>
	);
};

export const SiteList = ({ sites }: { sites: string[] }) => (
	<View>
		{sites.map((url, i) => (
			<Pressable
				key={url}
				accessibilityRole='link'
				accessibilityLabel={`${siteLabel(url)} を開く`}
				onPress={() => { void Linking.openURL(url).catch(() => undefined); }}
				style={({ pressed }) => [styles.site, pressed && styles.pressed]}
			>
				<Text style={styles.siteText} numberOfLines={2}>{i + 1}. {siteLabel(url)}</Text>
			</Pressable>
		))}
	</View>
);

/** 作業の詳細。開いているあいだも、届いた分だけ増える。 */
export const WorkSheet = ({ entries, live = false, label, since, ms = null, onClose }: {
	entries: WorkEntry[];
	live?: boolean;
	/** 見出し (無ければ状態から決める) */
	label?: string;
	since?: string;
	ms?: number | null;
	onClose: () => void;
}) => {
	const elapsed = useElapsed(live ? since : undefined);
	const tools = entries.filter(e => e.kind === 'tool').length;
	const time = live ? elapsed : ms !== null && ms >= 1000 ? durationText(ms) : null;
	return (
		<BottomSheet
			title={label ?? (live ? workSummary(entries, true, null).label : tools ? '作業の詳細' : '思考')}
			subtitle={[time, tools ? `ツール ${tools} 回` : null].filter(Boolean).join(' · ') || undefined}
			followEnd={live}
			onClose={onClose}
		>
			{entries.map(entry => (entry.kind === 'tool' ? (
				// 実行中から結果が届いたものに変わっても、開いた状態を引き継がないよう key は変わる
				<ToolEntry key={entry.key} entry={entry} initiallyOpen={entries.length === 1} />
			) : (
				<View key={entry.key} style={styles.thought}>
					{entry.text ? <Markdown text={entry.text} textStyle={styles.thoughtText} /> : null}
					{entry.sites.length ? <SiteList sites={entry.sites} /> : null}
				</View>
			)))}
			{live && !(entries[entries.length - 1]?.kind === 'tool' && (entries[entries.length - 1] as { running: boolean }).running) ? (
				<View style={styles.waiting} accessibilityLiveRegion='polite'>
					<AiLoading size={18} />
					<Muted>{entries.length ? '次の手順を考えています…' : 'まだ手順はありません。始まるとここに出ます。'}</Muted>
				</View>
			) : null}
		</BottomSheet>
	);
};

const styles = StyleSheet.create({
	pressed: { opacity: 0.6 },
	row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TOUCH },
	rowIcon: { width: 18, alignItems: 'center' },
	rowLabel: { color: colors.fgMuted, fontSize: fontSize.xs + 1, maxWidth: '55%' },
	rowLabelLive: { color: colors.fgStrong, fontWeight: '600' },
	rowTime: { color: colors.fgFaint, fontSize: fontSize.xs, fontVariant: ['tabular-nums'] },
	rowDetail: { flex: 1, color: colors.fgFaint, fontSize: fontSize.xs },
	rowFailed: { color: colors.danger, fontSize: fontSize.xs },
	tool: { gap: spacing.xs, minHeight: MIN_TOUCH, justifyContent: 'center' },
	toolHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
	toolCall: { flex: 1, color: colors.fg, fontSize: fontSize.xs + 1, lineHeight: 20 },
	faint: { color: colors.fgFaint },
	failedText: { color: colors.danger },
	output: { padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.bg },
	mono: { color: colors.fgFaint, fontFamily: MONO, fontSize: fontSize.xs, lineHeight: 18 },
	preview: { marginLeft: 14 + spacing.sm },
	thought: { gap: spacing.xs },
	thoughtText: { color: colors.fgMuted, fontSize: fontSize.xs + 1, lineHeight: 20 },
	site: { minHeight: MIN_TOUCH, justifyContent: 'center' },
	siteText: { color: colors.accentText, fontSize: fontSize.xs + 1, lineHeight: 20 },
	waiting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
