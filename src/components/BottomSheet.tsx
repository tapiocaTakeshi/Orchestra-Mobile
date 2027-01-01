/**
 * 画面の下から出る、中身の高さに合わせたシート。会話の 1 行を押したときの詳細に使う。
 * 後ろの会話が見えたままで、つまみを下へ引くか、後ろを押すと閉じる。編集に使う全画面のシートは ui.tsx の Sheet。
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from './ui';
import { colors, fontSize, radius, spacing } from '../theme';

/** これ以上引き下げるか、速く払ったら閉じる */
const CLOSE_DISTANCE = 90;
const CLOSE_VELOCITY = 0.8;

export const BottomSheet = ({ title, subtitle, onClose, followEnd, children }: {
	title: string;
	subtitle?: string;
	onClose: () => void;
	/** 中身が増えるあいだ、いちばん下を追いかける (上へ動かしたら止める) */
	followEnd?: boolean;
	children: React.ReactNode;
}) => {
	const insets = useSafeAreaInsets();
	const { height } = useWindowDimensions();
	const offset = useRef(new Animated.Value(height)).current;
	const closing = useRef(false);
	const scroll = useRef<ScrollView>(null);
	const atEnd = useRef(true);
	// PanResponder は 1 度だけ作るので、最新の値は ref から読む
	const latest = useRef({ onClose, height });
	latest.current = { onClose, height };

	useEffect(() => {
		let alive = true;
		const open = (reduce: boolean) => {
			if (!alive) return;
			if (reduce) offset.setValue(0);
			else Animated.timing(offset, { toValue: 0, duration: 220, useNativeDriver: true }).start();
		};
		AccessibilityInfo.isReduceMotionEnabled().then(open, () => open(false));
		return () => { alive = false; };
	}, [offset]);

	const close = useMemo(() => () => {
		if (closing.current) return;
		closing.current = true;
		Animated.timing(offset, { toValue: latest.current.height, duration: 160, useNativeDriver: true }).start(() => latest.current.onClose());
	}, [offset]);

	const pan = useMemo(() => PanResponder.create({
		// 「閉じる」ボタンを押せるように、下へ動かしたときだけ受け取る
		onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && g.dy > Math.abs(g.dx),
		onPanResponderMove: (_, g) => offset.setValue(Math.max(0, g.dy)),
		onPanResponderRelease: (_, g) => {
			if (g.dy > CLOSE_DISTANCE || g.vy > CLOSE_VELOCITY) close();
			else Animated.spring(offset, { toValue: 0, bounciness: 0, useNativeDriver: true }).start();
		},
		onPanResponderTerminate: () => { Animated.spring(offset, { toValue: 0, bounciness: 0, useNativeDriver: true }).start(); },
	}), [offset, close]);

	return (
		<Modal transparent animationType='fade' statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
			<View style={styles.root}>
				<Pressable accessibilityRole='button' accessibilityLabel='詳細を閉じる' onPress={close} style={styles.scrim} />
				<Animated.View
					accessibilityViewIsModal
					onAccessibilityEscape={close}
					style={[styles.panel, { maxHeight: height * 0.8, paddingBottom: insets.bottom, transform: [{ translateY: offset }] }]}
				>
					<View {...pan.panHandlers}>
						<View style={styles.grabber} />
						<View style={styles.header}>
							<View style={styles.headerText}>
								<Text accessibilityRole='header' style={styles.title} numberOfLines={2}>{title}</Text>
								{subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
							</View>
							<IconButton icon='x' accessibilityLabel='閉じる' onPress={close} />
						</View>
					</View>
					<ScrollView
						ref={scroll}
						style={styles.scroll}
						contentContainerStyle={styles.content}
						scrollEventThrottle={16}
						onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
							atEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 60;
						}}
						onContentSizeChange={() => { if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false }); }}
					>
						{children}
					</ScrollView>
				</Animated.View>
			</View>
		</Modal>
	);
};

const styles = StyleSheet.create({
	root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
	scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
	panel: {
		width: '100%',
		maxWidth: 640,
		minHeight: 220,
		borderTopLeftRadius: radius.lg + 4,
		borderTopRightRadius: radius.lg + 4,
		backgroundColor: colors.bgElevated,
	},
	grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: spacing.sm, backgroundColor: colors.borderStrong },
	header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.xs },
	headerText: { flex: 1, gap: 2 },
	title: { color: colors.fgStrong, fontSize: fontSize.md, fontWeight: '600' },
	subtitle: { color: colors.fgFaint, fontSize: fontSize.xs, fontVariant: ['tabular-nums'] },
	scroll: { flexGrow: 0, flexShrink: 1 },
	content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xl, gap: spacing.md },
});
