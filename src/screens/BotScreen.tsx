/**
 * オーケストラボット。アプリの使い方に答え、プロジェクト・カンバン・クラウドエージェントの状況を調べるアシスタント。
 *
 * エージェントの起動・送信・停止は、ボットが提案したボタンをユーザーが押したときだけ実行する。押す前に、実際に送る
 * 内容をカードで見せる。カンバンは PC のワークスペースにあるので、接続中だけ内容を一緒に送る。
 */

import React, { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiLoading } from '../components/AiLoading';
import { BotSettingsSheet } from '../components/BotSettingsSheet';
import { Markdown } from '../components/Markdown';
import { Button, Icon, IconButton, IconName, Muted, Screen, ScreenHeader, confirmAction, useAutoGrow, useToast, webNoOutline } from '../components/ui';
import {
	BOT_NAME,
	BOT_PAGES,
	BotAction,
	BotActionItem,
	BotAppContext,
	BotMessage,
	MAX_BOT_INPUT,
	botActionDetail,
	botActionLabel,
	botModelLabel,
	isOpenAction,
	kanbanOutline,
} from '../lib/orchestraBot';
import { OpenPage, canOpenPage } from '../navigation';
import { useApp } from '../state/AppContext';
import { clearBotChat, pressBotAction, retryBot, sendToBot, useBotChat } from '../state/botChat';
import { useDivisionAuth } from '../state/DivisionAuthContext';
import { colors, fontSize, radius, spacing } from '../theme';

const SUGGESTIONS = [
	'動いているエージェントの状況を教えて',
	'カンバンで次にやるべきことは？',
	'README を整えるエージェントを起動して',
	'Division プロジェクトって何？',
];

/** PC のカンバンは LAN から読む。返事が遅いときは、無しで先に質問を送る */
const KANBAN_WAIT_MS = 5_000;

const ACTION_ICONS: Record<BotAction['type'], IconName> = {
	start_cloud_agent: 'play',
	send_cloud_message: 'send',
	stop_cloud_agent: 'square',
	open_cloud_agent: 'cloud',
	open_page: 'arrow-right',
};

const DONE_LABELS: Partial<Record<BotAction['type'], string>> = {
	start_cloud_agent: '起動しました',
	send_cloud_message: '送信しました',
	stop_cloud_agent: '停止しました',
};

const ActionCard = ({ item, onPress, onOpenSession }: {
	item: BotActionItem;
	onPress: () => void;
	onOpenSession: (id: string) => void;
}) => {
	const [expanded, setExpanded] = useState(false);
	const { action, status } = item;
	const detail = botActionDetail(action);
	const label = botActionLabel(action);
	if (isOpenAction(action)) {
		return <Button title={label} icon={ACTION_ICONS[action.type]} variant='secondary' size='sm' onPress={onPress} style={styles.openButton} />;
	}
	const sessionId = item.sessionId ?? (action.type === 'start_cloud_agent' ? undefined : action.sessionId);
	return (
		<View style={styles.action}>
			<View style={styles.actionHead}>
				<Icon name={ACTION_ICONS[action.type]} size={15} color={colors.fgMuted} />
				<Text style={styles.actionTitle}>{action.type === 'start_cloud_agent' && action.title ? action.title : label}</Text>
			</View>
			{detail ? (
				<Pressable
					accessibilityRole='button'
					accessibilityState={{ expanded }}
					accessibilityLabel={`送る内容: ${detail.text}`}
					onPress={() => setExpanded(v => !v)}
				>
					<Text style={styles.actionText} numberOfLines={expanded ? undefined : 4}>{detail.text}</Text>
				</Pressable>
			) : null}
			{detail?.notes.length ? <Text style={styles.actionNote}>{detail.notes.join(' · ')}</Text> : null}
			{item.error ? <Text accessibilityLiveRegion='polite' style={styles.actionError}>{item.error}</Text> : null}
			<View style={styles.actionButtons}>
				{status === 'done' ? (
					<View style={styles.doneRow} accessibilityLiveRegion='polite'>
						<Icon name='check' size={15} color={colors.success} />
						<Text style={styles.doneText}>{DONE_LABELS[action.type]}</Text>
					</View>
				) : (
					<Button
						title={status === 'failed' ? 'もう一度' : label}
						accessibilityLabel={status === 'failed' ? `もう一度、${label}` : label}
						size='sm'
						variant={action.type === 'stop_cloud_agent' ? 'danger' : 'primary'}
						loading={status === 'running'}
						onPress={onPress}
					/>
				)}
				{sessionId ? <Button title='会話を開く' size='sm' variant='ghost' onPress={() => onOpenSession(sessionId)} /> : null}
			</View>
		</View>
	);
};

const MessageView = ({ message, onAction, onOpenSession, onRetry }: {
	message: BotMessage;
	onAction: (index: number) => void;
	onOpenSession: (id: string) => void;
	onRetry?: () => void;
}) => {
	if (message.role === 'user') {
		return (
			<View style={styles.userWrap}>
				<View style={styles.userBubble}><Text selectable style={styles.userText}>{message.content}</Text></View>
			</View>
		);
	}
	if (message.failed) {
		return (
			<View style={styles.failed} accessibilityRole='alert'>
				<Text selectable style={styles.failedText}>{message.content}</Text>
				{onRetry ? <Button title='もう一度送る' icon='refresh-cw' size='sm' variant='secondary' onPress={onRetry} style={styles.openButton} /> : null}
			</View>
		);
	}
	return (
		<View style={styles.assistant}>
			<Markdown text={message.content} textStyle={styles.assistantText} />
			{message.actions?.map((item, i) => (
				<ActionCard key={i} item={item} onPress={() => onAction(i)} onOpenSession={onOpenSession} />
			))}
			{message.modelLabel ? <Text style={styles.meta}>{message.modelLabel}</Text> : null}
		</View>
	);
};

export const BotScreen = ({ onOpenPage }: { onOpenPage: OpenPage }) => {
	const { session } = useDivisionAuth();
	const { client, connection, snapshot } = useApp();
	const { loaded, messages, busy, model } = useBotChat(session?.userId);
	const insets = useSafeAreaInsets();
	const toast = useToast();
	const [draft, setDraft] = useState('');
	const [settingsOpen, setSettingsOpen] = useState(false);
	const scrollRef = useRef<ScrollView>(null);
	const grow = useAutoGrow(44, 160);

	const workspaceName = snapshot?.ide?.workspaceName;
	const context = useCallback(async (): Promise<BotAppContext> => {
		if (!client) return {};
		const wait = new Promise<null>(resolve => setTimeout(() => resolve(null), KANBAN_WAIT_MS));
		const kanban = await Promise.race([client.getKanban().catch(() => null), wait]);
		return {
			...(workspaceName ? { workspaceName } : {}),
			...(kanban ? { kanban: kanbanOutline(kanban.board, kanban.runtime?.runningTaskId) } : {}),
		};
	}, [client, workspaceName]);

	if (!session) return null;

	const send = (text: string) => {
		if (sendToBot(session, text, context)) setDraft('');
	};
	const canSend = loaded && !busy && !!draft.trim();

	const openSession = (cloudSessionId: string) => onOpenPage('cloud', { cloudSessionId });
	const press = (message: BotMessage, index: number) => {
		const action = message.actions?.[index]?.action;
		if (!action) return;
		if (action.type === 'open_cloud_agent') { openSession(action.sessionId); return; }
		if (action.type === 'open_page') {
			const { key, label } = BOT_PAGES[action.page];
			if (canOpenPage(key, !!connection)) onOpenPage(key);
			else toast.show(`${label}は PC に接続すると使えます`, 'info');
			return;
		}
		void pressBotAction(session, message.id, index);
	};

	const clear = async () => {
		const ok = await confirmAction({ title: '会話を消しますか？', message: '起動したエージェントはそのまま動き続けます。', confirmLabel: '消す', destructive: true });
		if (ok) clearBotChat();
	};

	return (
		<Screen>
			<KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={insets.top}>
				<ScreenHeader
					title={BOT_NAME}
					right={
						<>
							{messages.length > 0 ? <IconButton icon='trash-2' accessibilityLabel='会話を消す' onPress={() => void clear()} /> : null}
							<IconButton icon='settings' accessibilityLabel={`${BOT_NAME}の設定`} onPress={() => setSettingsOpen(true)} />
						</>
					}
				/>
				<ScrollView
					ref={scrollRef}
					style={styles.flex}
					contentContainerStyle={styles.content}
					keyboardShouldPersistTaps='handled'
					keyboardDismissMode='on-drag'
					onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
				>
					{loaded && messages.length === 0 ? (
						<View style={styles.greeting}>
							<Text style={styles.greetingTitle}>何を手伝いましょうか？</Text>
							<Muted style={styles.greetingLead}>使い方の質問、プロジェクトやエージェントの状況確認、エージェントの起動ができます。</Muted>
							<View style={styles.suggestions}>
								{SUGGESTIONS.map(text => (
									<Pressable
										key={text}
										accessibilityRole='button'
										onPress={() => send(text)}
										style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
									>
										<Text style={styles.suggestionText}>{text}</Text>
									</Pressable>
								))}
							</View>
						</View>
					) : null}
					{messages.map((message, i) => (
						<MessageView
							key={message.id}
							message={message}
							onAction={index => press(message, index)}
							onOpenSession={openSession}
							onRetry={i === messages.length - 1 && !busy ? () => retryBot(session, context) : undefined}
						/>
					))}
					{busy ? (
						<View style={styles.working} accessibilityLiveRegion='polite'>
							<AiLoading size={20} />
							<Text style={styles.workingText}>調べています…</Text>
						</View>
					) : null}
				</ScrollView>

				<View style={styles.composerWrap}>
					<View style={styles.composer}>
						<TextInput
							value={draft}
							onChangeText={setDraft}
							placeholder='オーケストラボットに質問する…'
							placeholderTextColor={colors.fgFaint}
							selectionColor={colors.accentText}
							accessibilityLabel='オーケストラボットへの質問'
							maxLength={MAX_BOT_INPUT}
							multiline
							onContentSizeChange={grow.onContentSizeChange}
							style={[styles.input, webNoOutline, grow.style]}
						/>
						<View style={styles.composerBar}>
							<Pressable
								accessibilityRole='button'
								accessibilityLabel={`モデル: ${botModelLabel(model)}。変更する`}
								onPress={() => setSettingsOpen(true)}
								hitSlop={6}
								style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
							>
								<Icon name='cpu' size={15} color={colors.fgFaint} />
								<Text style={styles.chipText} numberOfLines={1}>{botModelLabel(model)}</Text>
							</Pressable>
							<Pressable
								accessibilityRole='button'
								accessibilityLabel='送信'
								accessibilityState={{ disabled: !canSend, busy }}
								disabled={!canSend}
								onPress={() => send(draft)}
								style={({ pressed }) => [styles.sendButton, !canSend && styles.sendOff, pressed && styles.sendPressed]}
							>
								<Icon name='arrow-up' size={18} color={colors.onAccent} />
							</Pressable>
						</View>
					</View>
				</View>
			</KeyboardAvoidingView>
			{settingsOpen ? <BotSettingsSheet onClose={() => setSettingsOpen(false)} /> : null}
		</Screen>
	);
};

const styles = StyleSheet.create({
	flex: { flex: 1 },
	pressed: { backgroundColor: colors.bgHover },
	content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.lg, gap: spacing.lg },
	greeting: { flexGrow: 1, justifyContent: 'center', gap: spacing.sm, paddingBottom: spacing.xl },
	greetingTitle: { color: colors.fgStrong, fontSize: fontSize.lg, fontWeight: '600' },
	greetingLead: { lineHeight: 21 },
	suggestions: { marginTop: spacing.md, gap: spacing.sm },
	suggestion: {
		minHeight: 48,
		justifyContent: 'center',
		paddingHorizontal: spacing.lg,
		paddingVertical: spacing.sm,
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.border,
	},
	suggestionText: { color: colors.fg, fontSize: fontSize.sm },
	userWrap: { alignItems: 'flex-end', paddingLeft: spacing.xl * 2 },
	userBubble: {
		borderRadius: 18,
		borderBottomRightRadius: 6,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		backgroundColor: colors.bgHover,
	},
	userText: { color: colors.fg, fontSize: fontSize.sm, lineHeight: 21 },
	assistant: { gap: spacing.md },
	assistantText: { color: colors.fg, fontSize: fontSize.sm, lineHeight: 22 },
	meta: { color: colors.fgFaint, fontSize: fontSize.xs },
	failed: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
	failedText: { color: colors.fg, fontSize: fontSize.sm, lineHeight: 21 },
	openButton: { alignSelf: 'flex-start' },
	action: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgElevated },
	actionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
	actionTitle: { flex: 1, color: colors.fgStrong, fontSize: fontSize.sm, fontWeight: '600' },
	actionText: { color: colors.fgMuted, fontSize: fontSize.xs + 1, lineHeight: 20 },
	actionNote: { color: colors.fgFaint, fontSize: fontSize.xs, lineHeight: 18 },
	actionError: { color: colors.danger, fontSize: fontSize.xs + 1, lineHeight: 19 },
	actionButtons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
	doneRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 36 },
	doneText: { color: colors.fgMuted, fontSize: fontSize.sm },
	working: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
	workingText: { color: colors.fgFaint, fontSize: fontSize.xs + 1 },
	composerWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.sm },
	composer: {
		borderRadius: 24,
		borderWidth: 1,
		borderColor: colors.border,
		backgroundColor: colors.bgElevated,
		paddingHorizontal: spacing.sm,
		paddingTop: spacing.xs,
		paddingBottom: spacing.sm,
	},
	input: {
		minHeight: 44,
		maxHeight: 160,
		paddingHorizontal: spacing.xs + 2,
		paddingTop: spacing.sm,
		paddingBottom: spacing.xs,
		color: colors.fg,
		fontSize: fontSize.sm,
		lineHeight: 21,
		textAlignVertical: 'top',
	},
	composerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
	chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: spacing.sm, borderRadius: 16, flexShrink: 1 },
	chipText: { color: colors.fgFaint, fontSize: fontSize.xs, flexShrink: 1 },
	sendButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
	sendOff: { opacity: 0.4 },
	sendPressed: { opacity: 0.75 },
});
