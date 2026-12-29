/**
 * モバイル共通トークン。見た目は Grok Build のアプリに合わせる:
 * ほぼ黒の無彩色の地に、白〜グレーの文字を濃淡だけで置く。主な操作 (送信・主ボタン) は白の塗りに黒い文字。
 * 色が付くのはリンク・差分・状態の点だけで、線は「地よりわずかに明るいグレー」の細線にする。
 *
 *   - fg 系 … 文字 (淡い色)。fg を塗りに使うところ (チェック・バッジ等) は「淡い塗り + bg の文字」になる
 *   - bg 系 … 地 (濃い色)
 */

export const colors = {
	bg: '#141414', // 画面の地
	bgSidebar: '#191919', // ナビゲーションドロワーの地
	bgElevated: '#1e1e1e', // 入力欄の箱・カード
	bgInput: '#1e1e1e', // 1 行の入力欄
	bgHover: '#292929', // 押したとき・選択中・自分の吹き出し
	bgSunken: '#101010', // 読み込み枠など、一段沈んだ面
	border: '#333333', // 区切りの細線
	borderStrong: '#696969', // 操作できる部品の縁 (bg・bgElevated の上で 3:1 以上)

	fg: '#e1e1e1', // 本文
	fgStrong: '#fcfcfc', // 見出し
	fgMuted: '#c2c2c2',
	// プレースホルダ・補足。地 (bg) だけでなく、ドロワー (bgSidebar)・押したとき (bgHover) の上でも 4.5:1 を保つ
	fgFaint: '#9a9a9a',

	// 主な操作の塗り。色は使わず白にする
	accent: '#fcfcfc',
	accentPressed: '#d4d4d4',
	/** accent の塗りの上に置く文字・アイコン */
	onAccent: '#141414',
	/** リンク・印の文字色 */
	accentText: '#8fb8e8',

	success: '#72b98a',
	warning: '#e0af68', // 「確認待ち」のドット
	/** warning の薄い地 (注意の帯・札) の上に置く文字 */
	warningText: '#e0af68',
	danger: '#fc6b83',
	running: '#599ce7', // 「作業中」の印

	// 状態を示す面の薄い地
	successSoft: '#1f3226',
	warningSoft: '#352a18',
	dangerSoft: '#382027',

	/** 画像・動画の後ろの地 */
	media: '#000000',
	/** デザインの HTML を描く紙の地 */
	paper: '#ffffff',

	/** ドロワーの後ろの半透明の地 */
	scrim: 'rgba(0, 0, 0, 0.6)',
	/** トースト等の影 */
	shadow: '#000000',
} as const;

/** `#rrggbb` に透明度を足す (デスクトップの `${color}22` と同じ書き方)。 */
export const withAlpha = (hex: string, alpha: string): string =>
	/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex;

const channels = (hex: string): [number, number, number] =>
	[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

const luminance = (hex: string): number => {
	const [r, g, b] = channels(hex).map(v => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG のコントラスト比 (`#rrggbb` どうし)。 */
export const contrastRatio = (a: string, b: string): number => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

const inkCache = new Map<string, string>();

/**
 * 鮮やかな色 (カンバンの優先度・ラベルなど、デスクトップと揃えた色) を小さな文字に使うための明るい色。
 * 色みは残したまま、暗い地の上で 4.5:1 に届くまで見出しの色 (fgStrong) へ寄せる。
 * 点や薄い地には元の色をそのまま使い、文字にだけこれを使う。
 */
export const inkOf = (hex: string, background: string = colors.bg): string => {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
	const key = `${hex}|${background}`;
	const cached = inkCache.get(key);
	if (cached) return cached;
	const from = channels(hex);
	const to = channels(colors.fgStrong);
	let ink = hex;
	for (let step = 0; step <= 20 && contrastRatio(ink, background) < 4.5; step++) {
		const t = step / 20;
		ink = `#${from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
	}
	inkCache.set(key, ink);
	return ink;
};

export const spacing = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 24,
} as const;

/** 押せる部品の最小の高さ。 */
export const MIN_TOUCH = 44;

/** 広い画面でのページの最大幅。wide は横に広く使うページ (カンバン・文書) 用。 */
export const layout = {
	content: 840,
	wide: 1120,
} as const;

/** 角は少し大きめに丸める。ボタンと入力欄は pill (両端が半円) にする。 */
export const radius = {
	sm: 8,
	md: 12,
	lg: 16,
	pill: 999,
} as const;

export const fontSize = {
	xs: 12,
	sm: 15,
	md: 17,
	lg: 22,
	xl: 28,
} as const;
