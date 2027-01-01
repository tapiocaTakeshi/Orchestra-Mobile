/**
 * いつも見えるタスク一覧。電話では入力欄のすぐ上に、いまの前後だけを出し、押すと下からのシートで全部見る。
 * 広い画面 (タブレット) では会話の右に全部出す。中身は lib/taskList.ts。
 */

import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { AiLoading } from './AiLoading';
import { BottomSheet } from './BottomSheet';
import { Icon } from './ui';
import { PlanTaskState } from '../lib/divisionCloud';
import { TaskGroup, TaskItem, taskProgress, taskWindow } from '../lib/taskList';
import { colors, fontSize, MIN_TOUCH, radius, spacing } from '../theme';

/** この幅から、一覧を会話の右に出す */
const SIDE_MIN_WIDTH = 900;
/** 入力欄の上に出すタスクの数 */
const DOCK_ROWS = 3;

const STATE_LABELS: Record<PlanTaskState, string> = { pending: '未着手', running: '作業中', done: '完了', failed: '失敗', interrupted: '中断' };
const GROUP_LABELS: Record<TaskGroup['kind'], string> = { division: 'タスク', agent: 'いまのタスクの手順' };

export const useTaskSide = () => useWindowDimensions().width >= SIDE_MIN_WIDTH;

const countText = (items: readonly TaskItem[]) => {
	const { done, failed, total } = taskProgress(items);
	return `${done}/${total} 完了${failed ? ` · ${failed} 失敗` : ''}`;
};

/** ☑ 完了 / ☒ 失敗 / くるくる 作業中 / ☐ 未着手 / ⊟ 中断 */
const Marker = ({ state }: { state: PlanTaskState }) => (
	<View style={styles.marker}>
		{state === 'done' ? <Icon name='check-square' size={14} color={colors.success} />
			: state === 'failed' ? <Icon name='x-square' size={14} color={colors.danger} />
				: state === 'running' ? <AiLoading size={15} />
					: state === 'interrupted' ? <Icon name='minus-square' size={14} color={colors.fgFaint} />
						: <Icon name='square' size={14} color={colors.fgFaint} />}
	</View>
);

const TaskRow = ({ item, compact }: { item: TaskItem; compact?: boolean }) => (
	<View style={styles.task} accessible accessibilityLabel={`${item.roleName ? `${item.roleName}: ` : ''}${item.title}。${STATE_LABELS[item.state]}`}>
		<Marker state={item.state} />
		<View style={styles.flex}>
			<Text
				numberOfLines={compact ? 1 : undefined}
				style={[styles.title, item.state === 'running' && styles.running, (item.state === 'done' || item.state === 'interrupted') && styles.finished]}
			>
				{item.roleName ? <Text style={styles.role}>{item.roleName}  </Text> : null}
				{item.title}
			</Text>
			{!compact && item.model ? <Text style={styles.model} numberOfLines={1}>{item.model}</Text> : null}
		</View>
	</View>
);

/** 全部のタスク。 */
export const TaskGroups = ({ groups }: { groups: TaskGroup[] }) => {
	// 1 つ目がエージェントのチェックリストだけなら、それが一覧そのもの
	const label = (g: TaskGroup, i: number) => (i === 0 ? GROUP_LABELS.division : GROUP_LABELS[g.kind]);
	return (
		<>
			{groups.map((group, i) => (
				<View key={group.kind} style={styles.group}>
					<View style={styles.groupHead}>
						<Text accessibilityRole='header' style={styles.groupTitle}>{label(group, i)}</Text>
						<Text style={styles.count}>{countText(group.items)}</Text>
					</View>
					{group.items.map((item, n) => <TaskRow key={n} item={item} />)}
				</View>
			))}
		</>
	);
};

/** 広い画面の右の列。 */
export const TaskSide = ({ groups }: { groups: TaskGroup[] }) => (groups.length ? (
	<ScrollView style={styles.side} contentContainerStyle={styles.sideContent}>
		<TaskGroups groups={groups} />
	</ScrollView>
) : null);

/** 入力欄の上の一覧。キーボードを出しているあいだと、全部終わったあとは見出しの 1 行だけにする。 */
export const TaskDock = ({ groups }: { groups: TaskGroup[] }) => {
	const [open, setOpen] = useState(false);
	const [typing, setTyping] = useState(false);
	useEffect(() => {
		const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
		const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
		return () => { show?.remove(); hide?.remove(); };
	}, []);
	if (!groups.length) return null;
	const { items } = groups[0];
	const rows = typing || items.every(i => i.state === 'done') ? [] : taskWindow(items, DOCK_ROWS);
	const current = taskProgress(items).current;
	const steps = groups[1] ? `手順 ${countText(groups[1].items)}` : '';
	return (
		<>
			<Pressable
				accessibilityRole='button'
				accessibilityLabel={`タスク ${countText(items)}${current ? `。作業中: ${current.title}` : ''}`}
				accessibilityHint='すべてのタスクを開く'
				onPress={() => setOpen(true)}
				style={({ pressed }) => [styles.dock, pressed && styles.pressed]}
			>
				<View style={styles.dockHead}>
					<Text style={styles.groupTitle}>タスク</Text>
					<Text style={styles.count}>{countText(items)}</Text>
					<Text style={[styles.count, styles.flex]} numberOfLines={1}>{rows.length ? steps : current?.title}</Text>
					<Icon name='chevron-up' size={14} color={colors.fgFaint} />
				</View>
				{rows.map((item, n) => <TaskRow key={n} item={item} compact />)}
			</Pressable>
			{open ? <BottomSheet title='タスク一覧' onClose={() => setOpen(false)}><TaskGroups groups={groups} /></BottomSheet> : null}
		</>
	);
};

const styles = StyleSheet.create({
	flex: { flex: 1 },
	pressed: { opacity: 0.6 },
	marker: { width: 18, height: 20, alignItems: 'center', justifyContent: 'center' },
	task: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 2 },
	title: { color: colors.fg, fontSize: fontSize.xs + 1, lineHeight: 20 },
	running: { color: colors.fgStrong, fontWeight: '600' },
	finished: { color: colors.fgFaint },
	role: { color: colors.fgFaint, fontWeight: '600' },
	model: { color: colors.fgFaint, fontSize: fontSize.xs },
	group: { gap: spacing.xs },
	groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
	groupTitle: { color: colors.fgStrong, fontSize: fontSize.xs + 1, fontWeight: '600' },
	count: { color: colors.fgFaint, fontSize: fontSize.xs, fontVariant: ['tabular-nums'] },
	side: { flexGrow: 0, flexShrink: 0, width: 260, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
	sideContent: { padding: spacing.lg, gap: spacing.lg },
	dock: {
		marginHorizontal: spacing.md,
		marginTop: spacing.xs,
		paddingHorizontal: spacing.md,
		paddingBottom: spacing.xs,
		borderRadius: radius.lg,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.bgElevated,
	},
	dockHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TOUCH - spacing.xs },
});
