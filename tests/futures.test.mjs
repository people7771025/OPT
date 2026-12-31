// 保護：MarginSimulator（Ch21）與 StockHedgeCalc（Ch23/Ch25）的台指期計算。
// WIP 2026-06-17：MarginSimulator 空單觸發價位曾算反（應為 current + D），此處釘住方向。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, render, badTokens } from './helpers/load-script.mjs';

const { MarginSimulator: MS, StockHedgeCalc: HC } = loadApp().api;

function parseMargin(text) {
  const n = s => Number(String(s).replace(/,/g, ''));
  const pl = text.match(/浮動損益\s*(([+-]?)NT\$(-?[\d,]+))/);
  const mc = text.match(/追繳（權益 ≤ 維持保證金）\s*(?:([\d.]+) 點|已觸發)\s*→\s*(跌到|漲到)\s*(-?\d+) 點/);
  const lq = text.match(/強制平倉（風險指標低於 25%）\s*(?:([\d.]+) 點|已觸發)\s*→\s*(跌到|漲到)\s*(-?\d+) 點/);
  return {
    plRaw: pl ? pl[1] : '',
    pl: pl ? n(pl[3]) * (pl[2] === '-' ? -1 : 1) : NaN,
    equity: n((text.match(/帳戶權益\s*NT\$([\d,-]+)/) || [])[1]),
    initial: n((text.match(/原始保證金\s*NT\$([\d,]+)/) || [])[1]),
    status: (text.match(/狀態\s*(✓ 正常|⚠ Margin Call|✗ 強制平倉)/) || [])[1],
    risk: n((text.match(/目前風險指標（權益 ÷ 原始保證金）\s*(-?\d+)%/) || [])[1]),
    mcPts: mc && (mc[1] === undefined ? '已觸發' : n(mc[1])), mcDir: mc && mc[2], mcPrice: mc && n(mc[3]),
    lqPts: lq && (lq[1] === undefined ? '已觸發' : n(lq[1])), lqDir: lq && lq[2], lqPrice: lq && n(lq[3]),
  };
}
const ms = st => parseMargin(render(MS, st).text);

describe('MarginSimulator：契約規格常數（與 Ch20 保證金表一致）', () => {
  test('TX / MTX / TMF 每點價值 200 / 50 / 10', () => {
    assert.equal(MS.CONTRACTS.TX.perPoint, 200);
    assert.equal(MS.CONTRACTS.MTX.perPoint, 50);
    assert.equal(MS.CONTRACTS.TMF.perPoint, 10);
  });
  test('原始 > 維持，且三契約保證金比例相同（MTX = TX/4、TMF = TX/20）', () => {
    for (const k of ['initial', 'maint']) {
      assert.equal(MS.CONTRACTS.MTX[k] * 4, MS.CONTRACTS.TX[k]);
      assert.equal(MS.CONTRACTS.TMF[k] * 20, MS.CONTRACTS.TX[k]);
    }
    for (const c of Object.values(MS.CONTRACTS)) assert.ok(c.initial > c.maint);
    assert.equal(MS.LIQUIDATION_RATIO, 0.25); // 期交所：約定比率不得低於 25%
  });
});

describe('MarginSimulator：預設情境快照（Ch21 widget：TX 多 1 口 @40000）', () => {
  const r = ms({ contract: 'TX', entry: 40000, current: 40000, qty: 1, side: 'long' });
  test('損益 0、權益 = 原始保證金 701,000、狀態正常', () => {
    assert.equal(r.pl, 0);
    assert.equal(r.equity, 701000);
    assert.equal(r.initial, 701000);
    assert.equal(r.status, '✓ 正常');
  });
  test('距追繳 815 點 → 跌到 39185；距強制平倉 2,629 點 → 跌到 37371（(701,000 − 175,250) ÷ 200 = 2628.75，與 Ch21 內文一致）', () => {
    assert.deepEqual([r.mcPts, r.mcDir, r.mcPrice], [815, '跌到', 39185]);
    assert.deepEqual([r.lqPts, r.lqDir, r.lqPrice], [2629, '跌到', 37371]);
  });
});

describe('MarginSimulator：手算答案', () => {
  test('空單方向：TX 空 1 口 @40000 → 漲到 40815 追繳、漲到 42629 強制平倉（WIP 修過的方向錯誤）', () => {
    const r = ms({ contract: 'TX', entry: 40000, current: 40000, qty: 1, side: 'short' });
    assert.deepEqual([r.mcDir, r.mcPrice, r.lqDir, r.lqPrice], ['漲到', 40815, '漲到', 42629]);
  });
  test('MTX 多 2 口 @40000、現 39700：損益 −30,000、權益 320,500、還差 515 點、追繳價仍為 39185', () => {
    const r = ms({ contract: 'MTX', entry: 40000, current: 39700, qty: 2, side: 'long' });
    assert.equal(r.pl, -30000);
    assert.equal(r.equity, 320500);
    assert.equal(r.mcPts, 515);
    assert.equal(r.mcPrice, 39185);
  });
  test('TMF 空 5 口 @40000、現 40400：損益 −20,000、權益 155,250、正常、追繳價 40815', () => {
    const r = ms({ contract: 'TMF', entry: 40000, current: 40400, qty: 5, side: 'short' });
    assert.equal(r.pl, -20000);
    assert.equal(r.equity, 155250);
    assert.equal(r.status, '✓ 正常');
    assert.equal(r.mcPrice, 40815);
  });
  test('空單獲利：TX 空 1 口 @40000、現 39500 → +100,000', () => {
    assert.equal(ms({ contract: 'TX', entry: 40000, current: 39500, qty: 1, side: 'short' }).pl, 100000);
  });
});

describe('MarginSimulator：狀態門檻與性質', () => {
  test('TX 多單：39186 正常 → 39180 與 37372 為 Margin Call → 37370 強制平倉', () => {
    const st = c => ms({ contract: 'TX', entry: 40000, current: c, qty: 1, side: 'long' }).status;
    assert.equal(st(39186), '✓ 正常');
    assert.equal(st(39180), '⚠ Margin Call');
    assert.equal(st(37372), '⚠ Margin Call');
    assert.equal(st(37370), '✗ 強制平倉');
  });
  test('TX 空單：40814 正常 → 40820 Margin Call → 42630 強制平倉（方向與多單相反）', () => {
    const st = c => ms({ contract: 'TX', entry: 40000, current: c, qty: 1, side: 'short' }).status;
    assert.equal(st(40814), '✓ 正常');
    assert.equal(st(40820), '⚠ Margin Call');
    assert.equal(st(42630), '✗ 強制平倉');
  });
  test('追繳價 = 進場價 ∓ (原始−維持)/每點價值，與口數、目前價無關', () => {
    for (const contract of ['TX', 'MTX', 'TMF'])
      for (const side of ['long', 'short'])
        for (const qty of [1, 3, 20])
          for (const delta of [0, 50, 600, 1200, 3000]) {
            const sgn = side === 'long' ? 1 : -1;
            const spec = MS.CONTRACTS[contract];
            const r = ms({ contract, entry: 40000, current: 40000 - sgn * delta, qty, side });
            const expected = 40000 - sgn * (spec.initial - spec.maint) / spec.perPoint;
            assert.equal(r.mcPrice, expected, `${contract} ${side} q=${qty} d=${delta}`);
          }
  });
  test('滑桿範圍上下限（10000/60000、1/20 口）三契約無 NaN', () => {
    for (const contract of ['TX', 'MTX', 'TMF']) for (const side of ['long', 'short'])
      for (const [entry, current] of [[10000, 60000], [60000, 10000]]) for (const qty of [1, 20]) {
        assert.deepEqual(badTokens(render(MS, { contract, entry, current, qty, side }).text), []);
      }
  });
  test('損益顯示不出現「NT$-0」（空單在進場價時 (current−entry)×−1 = −0）', () => {
    const r = ms({ contract: 'TX', entry: 40000, current: 40000, qty: 1, side: 'short' });
    assert.ok(!/NT\$-0\b/.test(r.plRaw), r.plRaw);
    assert.equal(r.plRaw, '+NT$0');
  });
});

describe('MarginSimulator：越過門檻之後', () => {
  test('已跌破維持保證金：追繳價仍是 39185 並標「已觸發」，不會越跌越低', () => {
    const r = ms({ contract: 'TX', entry: 40000, current: 39000, qty: 1, side: 'long' });
    assert.deepEqual([r.mcPts, r.mcPrice], ['已觸發', 39185]);
    assert.deepEqual([r.lqPts, r.lqPrice], [1629, 37371]);
  });
  test('風險指標 = 權益 ÷ 原始保證金：TX 39000 → 501,000 ÷ 701,000 = 71%', () => {
    assert.equal(ms({ contract: 'TX', entry: 40000, current: 39000, qty: 1, side: 'long' }).risk, 71);
  });
  test('兩條線都越過：都標「已觸發」，價位不變', () => {
    const r = ms({ contract: 'MTX', entry: 40000, current: 43000, qty: 2, side: 'short' });
    assert.deepEqual([r.mcPts, r.mcPrice, r.lqPts, r.lqPrice, r.status], ['已觸發', 40815, '已觸發', 42629, '✗ 強制平倉']);
  });
});

function parseHedge(text) {
  return {
    exact: Number((text.match(/理論口數（連續可分）\s*([\d.]+)/) || [])[1]),
    rounded: Number((text.match(/實際應賣口數\s*(\d+) 口/) || [])[1]),
    perContract: Number(((text.match(/每口避險規模\s*NT\$([\d,]+)/) || [])[1] || '').replace(/,/g, '')),
    residualLabel: (text.match(/(殘餘多頭暴險|過度避險（變空頭）|完全對沖)/) || [])[1],
    residualPct: Number((text.match(/(?:殘餘多頭暴險|過度避險（變空頭）|完全對沖)\s*([+-]?[\d.]+)%/) || [])[1]),
  };
}
const hc = st => parseHedge(render(HC, st).text);

describe('StockHedgeCalc：預設情境（Ch23 widget：300 萬、β1.1、指數 40000、TMF）', () => {
  const r = hc({ totalValue: 3000000, beta: 1.1, indexLevel: 40000, contract: 'TMF' });
  test('理論 8.25 口 → 取 8 口；每口 NT$400,000；殘餘多頭 +3.3%', () => {
    assert.equal(r.exact, 8.25);
    assert.equal(r.rounded, 8);
    assert.equal(r.perContract, 400000);
    assert.equal(r.residualLabel, '殘餘多頭暴險');
    assert.equal(r.residualPct, 3.3);
  });
  test('指數滑桿涵蓋現在的指數（與 MarginSimulator 同為 10000–60000）；提示的微台規模跟著指數變', () => {
    const { html, text } = render(HC, { totalValue: 3000000, beta: 1.1, indexLevel: 40000, contract: 'TMF' });
    assert.match(html, /min="10000" max="60000"/); assert.doesNotMatch(html, /max="25000"/);
    assert.match(text, /1 口約 NT\$40 萬/);
  });
});

describe('StockHedgeCalc：手算答案與邊界', () => {
  test('同組合改 TX：0.4125 口 → 0 口，暴險全留 +110%', () => {
    const r = hc({ totalValue: 3000000, beta: 1.1, indexLevel: 40000, contract: 'TX' });
    assert.equal(r.exact, 0.41);
    assert.equal(r.rounded, 0);
    assert.equal(r.residualLabel, '殘餘多頭暴險');
    assert.equal(r.residualPct, 110);
  });
  test('同組合改 MTX：1.65 口 → 2 口，過度避險 −23.3%', () => {
    const r = hc({ totalValue: 3000000, beta: 1.1, indexLevel: 40000, contract: 'MTX' });
    assert.equal(r.exact, 1.65);
    assert.equal(r.rounded, 2);
    assert.equal(r.residualLabel, '過度避險（變空頭）');
    assert.equal(r.residualPct, -23.3);
  });
  test('Ch25 測驗：400 萬 × β1.1 ÷ (40000×50) = 2.2 口 → 2 口 MTX', () => {
    const r = hc({ totalValue: 4000000, beta: 1.1, indexLevel: 40000, contract: 'MTX' });
    assert.equal(r.exact, 2.2);
    assert.equal(r.rounded, 2);
  });
  test('口數 < 0.5 取整為 0：殘餘暴險 = β × 100%，不輸出 NaN', () => {
    const { text } = render(HC, { totalValue: 200000, beta: 0.3, indexLevel: 25000, contract: 'TX' });
    const r = parseHedge(text);
    assert.equal(r.rounded, 0);
    assert.equal(r.residualPct, 30);
    assert.deepEqual(badTokens(text), []);
  });
  test('剛好整除：完全對沖 0.0%', () => {
    const r = hc({ totalValue: 2000000, beta: 1, indexLevel: 20000, contract: 'MTX' });
    assert.equal(r.residualLabel, '完全對沖');
    assert.equal(r.residualPct, 0);
  });
  test('口數與 β 成正比、與指數成反比', () => {
    const a = hc({ totalValue: 5000000, beta: 1, indexLevel: 20000, contract: 'MTX' }).exact;
    const b = hc({ totalValue: 5000000, beta: 2, indexLevel: 20000, contract: 'MTX' }).exact;
    const c = hc({ totalValue: 5000000, beta: 1, indexLevel: 25000, contract: 'MTX' }).exact;
    assert.equal(b, a * 2);
    assert.ok(Math.abs(c - a * 0.8) < 0.01);
  });
});
