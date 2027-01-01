/**
 * オーケストラボットの設定 (使うモデル)。ボットの画面の歯車と、ホームのアカウントから開く。
 */

import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { BotModelPicker } from './CloudModelPicker';
import { Muted, SectionTitle, Sheet } from './ui';
import { BOT_NAME } from '../lib/orchestraBot';
import { setBotModel, useBotChat } from '../state/botChat';
import { useDivisionAuth } from '../state/DivisionAuthContext';
import { spacing } from '../theme';

export const BotSettingsSheet = ({ onClose }: { onClose: () => void }) => {
	const { session } = useDivisionAuth();
	const { model } = useBotChat(session?.userId);
	return (
		<Sheet title={`${BOT_NAME}の設定`} onClose={onClose}>
			<ScrollView contentContainerStyle={styles.content}>
				<SectionTitle>モデル</SectionTitle>
				<Muted>ボットの返答に使うモデルです。次の質問から切り替わります。ボットが起動するエージェントのモデルは変わりません。</Muted>
				<BotModelPicker auth={session} value={model} onChange={setBotModel} />
			</ScrollView>
		</Sheet>
	);
};

const styles = StyleSheet.create({
	content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
});
