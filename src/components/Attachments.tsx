/** 指示の入力欄の添付: 写真・ファイルを選ぶボタンと、選んだものの札。送ったあとの会話に出す札も。 */

import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { addAttachments, attachmentDetail, DraftAttachment, formatSize, MAX_ATTACHMENTS, pasteAttachment, splitPaste } from '../lib/attachments';
import { CloudAttachment } from '../lib/divisionCloud';
import { pickFiles, pickImages } from '../lib/pickAttachments';
import { colors, fontSize, radius, spacing } from '../theme';
import { Icon, IconButton, IconName, useToast } from './ui';

type Update = (change: (list: DraftAttachment[]) => DraftAttachment[]) => void;

/** 入力欄の変化。長い貼り付けは添付に回し、本文に残すものを返す。 */
export const useLongPaste = (attachments: readonly DraftAttachment[], update: Update, enabled: boolean) => {
	const toast = useToast();
	return (before: string, after: string): string => {
		const split = enabled ? splitPaste(before, after) : null;
		if (!split) return after;
		const { list, issue } = addAttachments(attachments, [pasteAttachment(split.pasted, attachments)]);
		if (issue) {
			// 添付にできなければ、貼り付けたものを失わないよう本文に残す
			toast.show(issue, 'error');
			return after;
		}
		update(() => list);
		return split.rest;
	};
};

export const AttachButtons = ({ attachments, onChange, disabled }: { attachments: readonly DraftAttachment[]; onChange: Update; disabled?: boolean }) => {
	const toast = useToast();
	const [picking, setPicking] = useState(false);
	const pick = async (choose: () => Promise<DraftAttachment[]>) => {
		if (attachments.length >= MAX_ATTACHMENTS) {
			toast.show(`添付は ${MAX_ATTACHMENTS} 個までです`, 'info');
			return;
		}
		setPicking(true);
		try {
			const added = await choose();
			if (!added.length) return;
			const { issue } = addAttachments(attachments, added);
			onChange(list => addAttachments(list, added).list);
			if (issue) toast.show(issue, 'error');
		} catch (e) {
			toast.show(`添付できませんでした: ${e instanceof Error ? e.message : String(e)}`, 'error');
		} finally {
			setPicking(false);
		}
	};
	if (picking) return <View style={styles.picking}><ActivityIndicator size='small' color={colors.fgMuted} accessibilityLabel='添付を読み込み中' /></View>;
	return (
		<View style={styles.buttons}>
			<IconButton icon='image' accessibilityLabel='画像を添付' disabled={disabled} onPress={() => void pick(() => pickImages(MAX_ATTACHMENTS - attachments.length))} />
			<IconButton icon='paperclip' accessibilityLabel='ファイルを添付' disabled={disabled} onPress={() => void pick(pickFiles)} />
		</View>
	);
};

const KIND_ICON: Record<DraftAttachment['kind'], IconName> = { image: 'image', file: 'file', paste: 'file-text' };

/** 入力欄の上に並べる、送る前の添付 */
export const AttachmentChips = ({ attachments, onRemove, disabled }: { attachments: readonly DraftAttachment[]; onRemove: (key: string) => void; disabled?: boolean }) => {
	if (!attachments.length) return null;
	return (
		<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps='handled' contentContainerStyle={styles.chips}>
			{attachments.map(a => (
				<View key={a.key} style={styles.chip}>
					{a.previewUri
						? <Image source={{ uri: a.previewUri }} style={styles.thumb} accessibilityIgnoresInvertColors />
						: <Icon name={KIND_ICON[a.kind]} size={18} color={colors.fgMuted} />}
					<View style={styles.chipText}>
						<Text style={styles.name} numberOfLines={1}>{a.kind === 'paste' ? '貼り付けたテキスト' : a.name}</Text>
						<Text style={styles.detail}>{attachmentDetail(a)}</Text>
					</View>
					<Pressable
						accessibilityRole='button'
						accessibilityLabel={`${a.kind === 'paste' ? '貼り付けたテキスト' : a.name} を外す`}
						disabled={disabled}
						hitSlop={4}
						onPress={() => onRemove(a.key)}
						style={styles.remove}
					>
						<Icon name='x' size={16} color={colors.fgMuted} />
					</Pressable>
				</View>
			))}
		</ScrollView>
	);
};

/** 会話の中の、送ったファイル (画像は CloudMediaView で出す) */
export const SentFile = ({ file }: { file: CloudAttachment }) => (
	<View style={styles.chip} accessibilityLabel={`添付ファイル ${file.name}`}>
		<Icon name={file.lines ? 'file-text' : 'file'} size={18} color={colors.fgMuted} />
		<View style={styles.chipText}>
			<Text style={styles.name} numberOfLines={1}>{file.name}</Text>
			<Text style={styles.detail}>{file.lines ? `${file.lines.toLocaleString('en-US')} 行 · ` : ''}{formatSize(file.size)}</Text>
		</View>
	</View>
);

const styles = StyleSheet.create({
	buttons: { flexDirection: 'row', alignItems: 'center' },
	picking: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
	chips: { gap: spacing.sm, paddingTop: spacing.xs },
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: spacing.sm,
		maxWidth: 240,
		minHeight: 48,
		paddingLeft: spacing.sm,
		paddingRight: spacing.sm,
		borderRadius: radius.md,
		borderWidth: 1,
		borderColor: colors.border,
		backgroundColor: colors.bgSunken,
	},
	thumb: { width: 36, height: 36, borderRadius: radius.sm },
	chipText: { flexShrink: 1 },
	name: { color: colors.fg, fontSize: fontSize.xs },
	detail: { color: colors.fgFaint, fontSize: fontSize.xs },
	remove: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
});
