/**
 * クラウドエージェントが出したスクリーンショット・録画を、会話の中に表示する。
 *
 * 画像はすぐに読み込み、押すと全画面で開く。動画は通信量が大きいので、押されてから読み込む。
 * ネイティブの動画は WebView の <video> で再生する (iOS は data: URL の動画を再生できないので、ページの中で blob: にする)。
 * 保存は iOS なら共有シート、Web 版ならダウンロード。Android の標準の共有はファイルを渡せないので出さない。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { cloudErrorText, CloudMedia } from '../lib/divisionCloud';
import { MIN_TOUCH, colors, fontSize, radius, spacing } from '../theme';
import { HtmlPreview } from './HtmlPreview';
import { Icon, IconButton, useToast } from './ui';

const MAX_HEIGHT = 360;

/** 動画 1 本だけのページ。base64 と mime は呼び出し側で確かめてある (引用符やタグは入らない)。 */
export const videoHtml = (mime: string, base64: string): string => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain}</style>
<video id="v" controls playsinline muted></video>
<script>
var s="${base64}",b=atob(s),n=b.length,a=new Uint8Array(n);for(var i=0;i<n;i++)a[i]=b.charCodeAt(i);
document.getElementById("v").src=URL.createObjectURL(new Blob([a],{type:"${mime}"}));
</script>`;

export const CloudMediaView = ({ media, load, attached }: {
	media: CloudMedia;
	load: () => Promise<string>;
	/** ユーザーが添付したもの (読み上げの名前が変わる) */
	attached?: boolean;
}) => {
	const toast = useToast();
	const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>(media.kind === 'image' ? 'loading' : 'idle');
	const [base64, setBase64] = useState('');
	const [error, setError] = useState('');
	const [open, setOpen] = useState(false);
	const mounted = useRef(true);
	const loadRef = useRef(load);
	loadRef.current = load;

	const start = useCallback(async () => {
		setState('loading');
		try {
			const data = await loadRef.current();
			if (!mounted.current) return;
			setBase64(data);
			setState('ready');
		} catch (e) {
			if (!mounted.current) return;
			setError(cloudErrorText(e));
			setState('error');
		}
	}, []);

	useEffect(() => {
		mounted.current = true;
		if (media.kind === 'image') void start();
		return () => { mounted.current = false; };
	}, [media.kind, start]);

	const uri = `data:${media.mime};base64,${base64}`;
	const label = media.caption || media.name;
	const kindLabel = attached ? (media.kind === 'video' ? '添付した動画' : '添付した画像') : media.kind === 'video' ? '録画' : 'スクリーンショット';
	const canSave = Platform.OS === 'ios' || Platform.OS === 'web';

	const save = async () => {
		if (Platform.OS === 'web') {
			const a = document.createElement('a');
			a.href = uri;
			a.download = media.name;
			a.click();
			return;
		}
		await Share.share({ url: uri }).catch(() => toast.show('共有できませんでした', 'error'));
	};

	const ratio = media.width && media.height ? media.width / media.height : 16 / 10;
	// 縦長 (スマホの画面) は高さで抑える。読み込む前から同じ大きさの枠を取り、会話の位置が動かないようにする
	const frame = { aspectRatio: ratio, width: '100%' as const, maxWidth: Math.round(MAX_HEIGHT * ratio), maxHeight: MAX_HEIGHT };

	return (
		<View style={styles.root}>
			{state === 'ready' && media.kind === 'image' ? (
				<Pressable accessibilityRole='imagebutton' accessibilityLabel={`${kindLabel} ${label}。拡大する`} onPress={() => setOpen(true)}>
					<Image source={{ uri }} style={[styles.frame, frame]} resizeMode='contain' accessibilityIgnoresInvertColors />
				</Pressable>
			) : state === 'ready' ? (
				Platform.OS === 'web'
					? React.createElement('video', { src: uri, controls: true, muted: true, playsInline: true, 'aria-label': `${kindLabel} ${label}`, style: { ...frame, borderRadius: radius.md, backgroundColor: colors.media } })
					: <HtmlPreview html={videoHtml(media.mime, base64)} style={[styles.video, frame]} accessibilityLabel={`${kindLabel} ${label}`} />
			) : (
				<Pressable
					accessibilityRole='button'
					accessibilityLabel={state === 'loading' ? `${kindLabel} ${label} を読み込み中` : `${kindLabel} ${label} を読み込む`}
					disabled={state === 'loading'}
					onPress={() => void start()}
					style={({ pressed }) => [styles.frame, styles.placeholder, frame, pressed && styles.pressed]}
				>
					<Icon name={state === 'error' ? 'alert-circle' : media.kind === 'video' ? 'play' : 'image'} size={18} color={state === 'error' ? colors.danger : colors.fgMuted} />
					<Text style={[styles.hint, state === 'error' && { color: colors.danger }]}>
						{state === 'loading' ? '読み込み中…' : state === 'error' ? `${error}\n押して再試行` : `再生${media.size ? ` (${(media.size / 1024 / 1024).toFixed(1)} MB)` : ''}`}
					</Text>
				</Pressable>
			)}
			<View style={styles.captionRow}>
				<Text style={styles.caption} numberOfLines={2}>{label}</Text>
				{state === 'ready' && canSave ? <IconButton icon='download' accessibilityLabel={`${label} を保存`} onPress={() => void save()} /> : null}
			</View>
			{open ? (
				<Modal visible transparent animationType='fade' onRequestClose={() => setOpen(false)}>
					<Pressable style={styles.full} accessibilityRole='button' accessibilityLabel='閉じる' onPress={() => setOpen(false)}>
						<Image source={{ uri }} style={styles.fullImage} resizeMode='contain' accessibilityIgnoresInvertColors />
					</Pressable>
				</Modal>
			) : null}
		</View>
	);
};

const styles = StyleSheet.create({
	root: { gap: spacing.xs, marginVertical: spacing.xs },
	frame: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgElevated },
	video: { backgroundColor: colors.media },
	placeholder: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md, backgroundColor: colors.bgSunken },
	pressed: { backgroundColor: colors.bgHover },
	hint: { color: colors.fgMuted, fontSize: fontSize.xs, lineHeight: 18, textAlign: 'center' },
	captionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TOUCH },
	caption: { color: colors.fgFaint, fontSize: fontSize.xs, lineHeight: 18, flexShrink: 1 },
	full: { flex: 1, backgroundColor: colors.media, justifyContent: 'center' },
	fullImage: { width: '100%', height: '100%' },
});
