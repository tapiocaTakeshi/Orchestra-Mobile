/**
 * ページを見ているあいだに PC のツール実行が確認待ちになったとき、上に出す細い帯 (FR-018)。
 * 状態は色だけでなく形のあるアイコンと文言でも示し、押せる枠は高さ 44 を確保する。
 * 文字拡大では高さが伸びて折り返す。
 */

import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Icon } from './ui';
import { MIN_TOUCH, colors, fontSize, spacing, withAlpha } from '../theme';

export const APPROVAL_BAR_LABEL = 'ツールの実行が確認待ちです。チャットへ';

export const ApprovalBar = ({ onPress }: { onPress: () => void }) => (
	<Pressable
		accessibilityRole='button'
		accessibilityLabel={APPROVAL_BAR_LABEL}
		onPress={onPress}
		style={styles.approvalBar}
	>
		<Icon name='pause-circle' size={16} color={colors.warning} />
		<Text style={styles.approvalText}>ツールの実行が確認待ちです</Text>
		<Text style={styles.approvalLink}>チャットへ</Text>
		<Icon name='chevron-right' size={14} color={colors.fg} />
	</Pressable>
);

const styles = StyleSheet.create({
	approvalBar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: spacing.sm,
		minHeight: MIN_TOUCH,
		paddingVertical: spacing.sm,
		paddingHorizontal: spacing.lg,
		backgroundColor: colors.warningSoft,
		borderBottomWidth: 1,
		borderBottomColor: withAlpha(colors.warning, '66'),
	},
	approvalText: { flex: 1, color: colors.fgStrong, fontSize: fontSize.xs + 1 },
	// 色だけに頼らず、下線と矢印で導線を示す
	approvalLink: { color: colors.fgStrong, fontSize: fontSize.xs + 1, fontWeight: '600', textDecorationLine: 'underline' },
});
