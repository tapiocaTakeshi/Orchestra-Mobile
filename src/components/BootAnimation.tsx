/**
 * 起動時のアニメーション。赤い粒が渦を巻いて集まってロゴになり、続いて名前が浮かぶ (デスクトップの起動画面と同じ動き)。
 * 画面全体に重ねて出し、ロゴが組み上がってアプリの準備も済んだら、薄れて下の画面に替わる。
 * 1 つの値をネイティブドライバーで進めるだけなので、読み込み中でも滑らかに動く。
 * 動きを減らす設定では、完成したロゴだけを出す。
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize } from '../theme';

const LOGO = require('../../assets/boot-logo.png');
const LOGO_SIZE = 132;
const GATHER_MS = 1900;
const FADE_MS = 350;
/** 準備がこの時間を超えたら「起動しています…」を添える */
const SLOW_MS = 4000;
const LOGO_RED = '#dd1428';

/** 粒の行き先: 角度 (度) と半径 (ロゴの大きさに対する %) の並び。ロゴの塗られた所から拾ったもの */
const POINTS = [0,33,138,40,275,41,53,42,190,46,328,34,105,33,243,38,20,46,158,38,295,42,73,31,210,42,348,40,125,43,263,29,40,45,178,35,315,38,93,44,230,47,8,44,145,37,283,46,60,38,198,31,335,33,113,38,250,42,28,35,165,39,303,36,80,36,218,41,355,41,133,43,270,47,48,43,185,32,323,47,100,41,238,33,15,46,153,41,290,34,68,47,205,46,343,37,120,31,258,34,35,45,173,47,310,42,88,44,225,35,3,47,140,39,278,41,55,32,193,37,330,35,108,36,245,38,23,39,160,41,298,40,76,42,213,39,351,37,128,33,266,35,43,39,181,40,318,37,96,41,233,42,11,42,148,42,286,38,63,43,201,36,338,44,116,44,253,28,31,43,168,34,306,38,83,41,221,35,358,36,136,35,273,36,51,41,188,35,326,36,103,45,241,41,18,35,156,33,293,46,71,38,208,43,346,35,123,35,261,46,38,47,176,32,313,35,91,42,228,47];

const PARTICLES = Array.from({ length: POINTS.length / 2 }, (_, i) => {
	// 偏りの少ない疑似乱数 (毎回同じ並び)
	const spread = (i * 0.7549) % 1;
	const stagger = (i * 0.5698) % 1;
	return {
		angle: POINTS[i * 2],
		radius: (POINTS[i * 2 + 1] / 100) * LOGO_SIZE,
		farRadius: LOGO_SIZE * (0.75 + 0.7 * spread),
		start: 0.18 * stagger,
		size: 3 + 2.2 * stagger,
	};
});

const ease = Easing.inOut(Easing.cubic);
const STEPS = 12;

/** 0..1 の進み具合を、粒ごとの出発の遅れと緩急を付けた from → to に変える。 */
const track = (progress: Animated.Value, start: number, from: number, to: number, unit = '') => {
	const end = start + 0.62;
	const at = (i: number) => from + (to - from) * ease(i / STEPS);
	const inputRange = Array.from({ length: STEPS + 1 }, (_, i) => start + ((end - start) * i) / STEPS);
	const values = inputRange.map((_, i) => at(i));
	return unit
		? progress.interpolate({ inputRange, outputRange: values.map(v => `${v}${unit}`), extrapolate: 'clamp' })
		: progress.interpolate({ inputRange, outputRange: values, extrapolate: 'clamp' });
};

export const BootAnimation = ({ ready, onDone }: { ready: boolean; onDone: () => void }) => {
	const progress = useRef(new Animated.Value(0)).current;
	const fade = useRef(new Animated.Value(1)).current;
	const [formed, setFormed] = useState(false);
	const [slow, setSlow] = useState(false);
	const doneRef = useRef(onDone);
	doneRef.current = onDone;

	useEffect(() => {
		let alive = true;
		const gather = Animated.timing(progress, { toValue: 1, duration: GATHER_MS, easing: Easing.linear, useNativeDriver: true });
		const play = (reduceMotion: boolean) => {
			if (!alive) return;
			if (reduceMotion) {
				progress.setValue(1);
				setFormed(true);
				return;
			}
			gather.start(() => { if (alive) setFormed(true); });
		};
		AccessibilityInfo.isReduceMotionEnabled().then(play, () => play(false));
		const timer = setTimeout(() => setSlow(true), SLOW_MS);
		return () => { alive = false; clearTimeout(timer); gather.stop(); };
	}, [progress]);

	const leaving = formed && ready;
	useEffect(() => {
		if (!leaving) return;
		const out = Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: true });
		out.start(({ finished }) => { if (finished) doneRef.current(); });
		return () => out.stop();
	}, [leaving, fade]);

	const particles = useMemo(() => PARTICLES.map((p, i) => (
		<Animated.View
			key={i}
			style={[styles.particle, {
				width: p.size, height: p.size, borderRadius: p.size / 2, left: (LOGO_SIZE - p.size) / 2, top: (LOGO_SIZE - p.size) / 2,
				opacity: progress.interpolate({ inputRange: [p.start, p.start + 0.25, 0.86, 0.96], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }),
				transform: [
					{ rotate: track(progress, p.start, p.angle - 200, p.angle, 'deg') },
					{ translateX: track(progress, p.start, p.farRadius, p.radius) },
				],
			}]}
		/>
	)), [progress]);

	return (
		<Animated.View
			pointerEvents={leaving ? 'none' : 'auto'}
			accessibilityRole='progressbar'
			accessibilityLabel='Orchestra を起動しています'
			style={[styles.root, { opacity: fade }]}
		>
			<View style={styles.mark}>
				{particles}
				<Animated.View style={{ opacity: progress.interpolate({ inputRange: [0.8, 0.92], outputRange: [0, 1], extrapolate: 'clamp' }) }}>
					<Image source={LOGO} style={styles.logo} fadeDuration={0} />
				</Animated.View>
			</View>
			<Animated.Text
				style={[styles.name, {
					opacity: progress.interpolate({ inputRange: [0.45, 0.8], outputRange: [0, 1], extrapolate: 'clamp' }),
					transform: [{ translateY: progress.interpolate({ inputRange: [0.45, 0.8], outputRange: [12, 0], extrapolate: 'clamp' }) }],
				}]}
			>
				Orchestra
			</Animated.Text>
			<Text style={styles.note}>{slow && !ready ? '起動しています…' : ' '}</Text>
		</Animated.View>
	);
};

const styles = StyleSheet.create({
	root: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, overflow: 'hidden' },
	mark: { width: LOGO_SIZE, height: LOGO_SIZE },
	logo: { width: LOGO_SIZE, height: LOGO_SIZE },
	particle: { position: 'absolute', backgroundColor: LOGO_RED },
	name: { marginTop: 36, fontSize: 22, color: colors.fgStrong },
	note: { marginTop: 12, fontSize: fontSize.sm, color: colors.fgFaint },
});
