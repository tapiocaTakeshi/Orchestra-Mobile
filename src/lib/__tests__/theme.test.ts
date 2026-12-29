import { colors, contrastRatio } from '../../theme';

describe('テーマのコントラスト', () => {
	const surfaces = [colors.bg, colors.bgSidebar, colors.bgElevated, colors.bgHover];

	it('文字色はどの面の上でも 4.5:1 以上', () => {
		for (const ink of [colors.fg, colors.fgStrong, colors.fgMuted, colors.fgFaint, colors.accentText]) {
			for (const surface of surfaces) {
				expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('状態の薄い地の上の文字は 4.5:1 以上', () => {
		expect(contrastRatio(colors.fgStrong, colors.warningSoft)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(colors.warningText, colors.warningSoft)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(colors.fg, colors.dangerSoft)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(colors.fgStrong, colors.successSoft)).toBeGreaterThanOrEqual(4.5);
	});

	it('操作部品の縁は地とカードの上で 3:1 以上', () => {
		expect(contrastRatio(colors.borderStrong, colors.bg)).toBeGreaterThanOrEqual(3);
		expect(contrastRatio(colors.borderStrong, colors.bgElevated)).toBeGreaterThanOrEqual(3);
	});
});
