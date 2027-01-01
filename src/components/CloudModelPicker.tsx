/**
 * クラウドエージェントの「モデル」選び。新しいセッションのシートで使う。
 *
 * デスクトップの IDE のモデルの選択と同じく、先頭に "Division Project · <プロジェクト名>" を並べる。
 * Division Project を選ぶと、そのプロジェクトのリーダーが役割ごとにタスクを分け、各役割に割り当てたモデルが
 * サンドボックスで順に進める (model: 'division-project' + projectId)。続けて「既定 (プロジェクトの coder ロール)」と、
 * 1 つのモデルだけで動かす「単独モデル」。単独モデルは Division の登録モデルをプロバイダーごとに畳んで並べ、開いて選ぶ。
 * プロジェクトの一覧は CloudProjectPicker の useCloudProjects と同じもの。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AiLoading } from './AiLoading';
import { CloudProjects } from './CloudProjectPicker';
import { ErrorBanner, Icon, IconName, Muted } from './ui';
import { DivisionSession } from '../lib/divisionAuth';
import {
	CloudModelMode,
	CloudModelOption,
	CloudModelSelection,
	applyModelOption,
	cloudModelOptions,
	modelOptionKey,
	singleModelName,
	singleModelOption,
} from '../lib/divisionCloud';
import { CloudModelGroup, listCloudModels } from '../lib/divisionModels';
import { colors, fontSize, radius, spacing } from '../theme';

/** Division Project を一度に並べる数。多いときは「すべて表示」で広げる。 */
const COLLAPSED_PROJECTS = 5;

const MODE_ICONS: Record<CloudModelMode, IconName> = { division: 'users', default: 'cpu', custom: 'box' };

/** 単独で使えるモデルの一覧。シートを開くたびに読み直す。 */
const useCloudModels = (auth: DivisionSession | null) => {
	const [groups, setGroups] = useState<CloudModelGroup[]>([]);
	const [loading, setLoading] = useState(!!auth);
	const [error, setError] = useState<string | null>(null);
	const [nonce, setNonce] = useState(0);
	// auth はトークン更新で別オブジェクトになるので、最新のものを ref で読む
	const authRef = useRef(auth);
	authRef.current = auth;
	const userId = auth?.userId;
	useEffect(() => {
		const current = authRef.current;
		if (!current) { setGroups([]); setLoading(false); return; }
		let cancelled = false;
		setLoading(true);
		setError(null);
		void listCloudModels(current)
			.then(rows => { if (!cancelled) setGroups(rows); })
			.catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); })
			.finally(() => { if (!cancelled) setLoading(false); });
		return () => { cancelled = true; };
	}, [userId, nonce]);
	const reload = useCallback(() => setNonce(n => n + 1), []);
	return { groups, loading, error, reload };
};

const OptionRow = ({ option, selected, onPress }: { option: CloudModelOption; selected: boolean; onPress: () => void }) => (
	<Pressable
		accessibilityRole='radio'
		accessibilityState={{ selected }}
		accessibilityLabel={`モデル ${option.label}${option.active ? '、PC で有効' : ''}`}
		onPress={onPress}
		style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && styles.rowPressed]}
	>
		<Icon name={MODE_ICONS[option.mode]} size={16} color={selected ? colors.fg : colors.fgMuted} />
		<View style={styles.flex}>
			<View style={styles.labelLine}>
				<Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>{option.label}</Text>
				{option.active ? <View style={styles.activeDot} /> : null}
			</View>
			{option.detail ? <Text style={styles.detail} numberOfLines={2}>{option.detail}</Text> : null}
		</View>
		{selected ? <Icon name='check' size={16} color={colors.fg} /> : null}
	</Pressable>
);

/** 単独のモデルの一覧。プロバイダーごとに畳み、開いて選ぶ。value は 'provider/model' (選んでいなければ空)。 */
const SingleModelList = ({ auth, value, onSelect }: { auth: DivisionSession | null; value: string; onSelect: (option: CloudModelOption) => void }) => {
	const models = useCloudModels(auth);
	/** 開いているプロバイダー。触るまでは、選んでいるモデルのプロバイダーを開いておく */
	const [openGroup, setOpenGroup] = useState<string | null | undefined>(undefined);
	const selectedGroup = models.groups.find(g => g.models.some(m => m.value === value));
	const open = openGroup === undefined ? selectedGroup?.id ?? null : openGroup;
	const row = (option: CloudModelOption) => (
		<OptionRow key={option.key} option={option} selected={option.model === value} onPress={() => onSelect(option)} />
	);
	return (
		<>
			<View style={styles.list}>
				{/* 前回選んだモデルが一覧から消えていても (読み込めなくても)、見失わないよう出しておく */}
				{value && !selectedGroup && !models.loading
					? row(singleModelOption(value, singleModelName(value), models.error ? undefined : '一覧に見つかりません。別のモデルを選んでください'))
					: null}
				{models.groups.map(group => {
					const isOpen = group.id === open;
					const picked = group === selectedGroup ? group.models.find(m => m.value === value) : undefined;
					return (
						<View key={group.id} style={styles.list}>
							<Pressable
								accessibilityRole='button'
								accessibilityState={{ expanded: isOpen }}
								accessibilityLabel={`${group.label} のモデル ${group.models.length} 件${picked ? `、${picked.label} を選択中` : ''}`}
								onPress={() => setOpenGroup(isOpen ? null : group.id)}
								style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
							>
								<Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={16} color={colors.fgMuted} />
								<Text style={[styles.label, styles.flex, picked && styles.labelSelected]} numberOfLines={1}>{group.label}</Text>
								<Text style={styles.count} numberOfLines={1}>{picked && !isOpen ? picked.label : group.models.length}</Text>
							</Pressable>
							{isOpen ? (
								<View style={[styles.list, styles.nested]}>
									{group.models.map(m => row(singleModelOption(m.value, m.label, m.label === m.modelId ? undefined : m.modelId)))}
								</View>
							) : null}
						</View>
					);
				})}
				{models.loading ? (
					<View style={styles.loadingRow}>
						<AiLoading size={20} />
						<Muted>モデルの一覧を読み込んでいます…</Muted>
					</View>
				) : null}
			</View>
			{models.error ? (
				<ErrorBanner tone='warning' message={models.error} onRetry={models.reload} style={styles.banner} />
			) : null}
			{!models.loading && !models.error && models.groups.length === 0 ? <Muted>選べるモデルがありません。</Muted> : null}
		</>
	);
};

/** オーケストラボットのモデル。「自動」(サーバーの既定) か、単独のモデル。value が空なら自動。 */
export const BotModelPicker = ({ auth, value, onChange }: { auth: DivisionSession | null; value: string; onChange: (model: string) => void }) => (
	<View style={styles.wrap}>
		<OptionRow
			option={{ key: 'default', mode: 'default', label: '自動', detail: 'Division のおすすめのモデルで答えます' }}
			selected={!value}
			onPress={() => onChange('')}
		/>
		<SingleModelList auth={auth} value={value} onSelect={option => onChange(option.model ?? '')} />
	</View>
);

export const CloudModelPicker = ({ auth, projects, value, onChange }: {
	auth: DivisionSession | null;
	projects: CloudProjects;
	value: CloudModelSelection;
	onChange: (next: CloudModelSelection) => void;
}) => {
	const [expanded, setExpanded] = useState(false);
	const options = cloudModelOptions(projects.projects, value.mode === 'division' ? value.projectId : undefined);
	const selectedKey = modelOptionKey(value);
	const division = options.filter(o => o.mode === 'division');
	const rest = options.filter(o => o.mode !== 'division');
	// 選んでいるものが畳んだ範囲の外にあっても見えるようにする
	const shownDivision = expanded || division.length <= COLLAPSED_PROJECTS
		? division
		: division.filter((o, i) => i < COLLAPSED_PROJECTS || o.key === selectedKey);
	const hidden = division.length - shownDivision.length;

	const select = (option: CloudModelOption) => onChange(applyModelOption(value, option));
	const row = (option: CloudModelOption) => (
		<OptionRow key={option.key} option={option} selected={option.key === selectedKey} onPress={() => select(option)} />
	);

	return (
		<View style={styles.wrap}>
			<View style={styles.list}>
				{shownDivision.map(row)}
				{hidden > 0 ? (
					<Pressable accessibilityRole='button' onPress={() => setExpanded(true)} style={styles.more}>
						<Text style={styles.moreText}>Division Project をすべて表示 (+{hidden})</Text>
					</Pressable>
				) : null}
				{projects.loading ? (
					<View style={styles.loadingRow}>
						<AiLoading size={20} />
						<Muted>Division のプロジェクトを読み込んでいます…</Muted>
					</View>
				) : null}
				{rest.map(row)}
			</View>
			<Text style={styles.heading}>単独モデル</Text>
			<Muted>選んだ 1 つのモデルだけで、最初から最後まで進めます。</Muted>
			<SingleModelList auth={auth} value={value.mode === 'custom' ? value.model : ''} onSelect={select} />
			{projects.error ? (
				<ErrorBanner tone='warning' message={projects.error} onRetry={projects.reload} style={styles.banner} />
			) : null}
			{!projects.loading && !projects.error && projects.projects.length === 0 ? (
				<Muted>Division のプロジェクトが無いため、Division Project は選べません。PC の Orchestra で作って保存すると並びます。</Muted>
			) : null}
		</View>
	);
};

const styles = StyleSheet.create({
	flex: { flex: 1 },
	wrap: { gap: spacing.sm },
	list: { gap: spacing.xs },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: spacing.sm,
		minHeight: 48,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		borderRadius: radius.md,
		borderWidth: 1,
		borderColor: colors.border,
	},
	rowSelected: { borderColor: colors.borderStrong, backgroundColor: colors.bgHover },
	rowPressed: { opacity: 0.6 },
	labelLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
	label: { color: colors.fgMuted, fontSize: fontSize.xs + 1, fontWeight: '600', flexShrink: 1 },
	labelSelected: { color: colors.fg },
	detail: { color: colors.fgFaint, fontSize: fontSize.xs, marginTop: 2 },
	heading: { color: colors.fgMuted, fontSize: fontSize.xs + 1, fontWeight: '600', marginTop: spacing.sm },
	count: { color: colors.fgFaint, fontSize: fontSize.xs, flexShrink: 1 },
	nested: { marginLeft: spacing.lg },
	activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
	more: { minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.sm, alignSelf: 'flex-start' },
	moreText: { color: colors.accentText, fontSize: fontSize.xs + 1, fontWeight: '600' },
	loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 36 },
	banner: { marginHorizontal: 0 },
});
