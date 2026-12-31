// 內文數字範例回歸測試：直接從 index.html 擷取內文數字，用 node 重算後比對。
// 對應 tests/AUDIT-2026-11.md（含 2026-12 後續）；修正過的項目在這裡釘住。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readIndexHtml, contentHtml, htmlToText, loadApp, extractV2Config } from './helpers/load-script.mjs';

const body = contentHtml(readIndexHtml());
const section = id => {
  const i = body.indexOf(`<section data-chapter="${id}">`);
  assert.ok(i >= 0, id);
  const j = body.indexOf('<section data-chapter=', i + 10);
  return htmlToText(body.slice(i, j < 0 ? undefined : j)).replace(/\s+/g, ' ');
};
const n = s => Number(String(s).replace(/,/g, ''));
const { MarginSimulator: MS, Math2 } = loadApp().api;
const V2 = (() => { const w = {}; vm.runInNewContext(extractV2Config(), { window: w }); return w.V2; })();
const quiz = id => { const q = Array.isArray(V2.q) ? V2.q.find(x => x.id === id) : V2.q[id]; assert.ok(q, id); return q; };
const right = id => { const q = quiz(id); return q.options[q.answer]; };
const near = (got, want, tol) => assert.ok(Math.abs(got - want) <= tol, `${got} vs ${want}`);
const bs = (S, K, dte, iv, call = true) => Math2.bs(S, K, dte / 365, 0.045, iv, call);

describe('Ch20 / Ch21：保證金表與 MarginSimulator 常數一致', () => {
  const ch20 = section('ch20');
  for (const [label, key] of [['TX', 'TX'], ['MTX', 'MTX'], ['TMF（微台）', 'TMF']]) {
    test(`保證金表 ${label} 列 = 元件常數`, () => {
      const m = ch20.match(new RegExp(`(?:^| )${label.replace(/[()（）]/g, '.')} NT\\$([\\d,]+) NT\\$([\\d,]+) NT\\$([\\d,]+)`));
      assert.ok(m, label);
      const c = MS.CONTRACTS[key];
      assert.deepEqual([n(m[1]), n(m[2])], [c.initial, c.maint]);
    });
  }
  test('Ch20：三契約槓桿 ≈ 11 倍（8,000,000 ÷ 701,000）', () => {
    assert.match(ch20, /11 倍/); assert.doesNotMatch(ch20, /22 ?倍|22x/);
    for (const c of Object.values(MS.CONTRACTS)) assert.equal(Math.round(40000 * c.perPoint / c.initial), 11);
    assert.equal(right('opt-ch25-02'), '11 倍');
  });
  test('Ch20：NT$100 萬選約的追繳距離與跌 1% 損益', () => {
    const { TX, MTX, TMF } = MS.CONTRACTS;
    assert.equal((1e6 - TX.maint) / 200, 2310); assert.equal((1e6 - MTX.maint) / 50, 17310);
    assert.equal(1e6 - 2 * TMF.initial, 929900); assert.equal(3 * TMF.initial, 105150); assert.equal(1e6 - MTX.initial, 824750);
    assert.equal(5 * TMF.initial, MTX.initial);
    for (const t of ['2,310 點', '17,310 點', '929,900', '105,150', '824,750', '815 點', 'NT$8,000', 'NT$80,000']) assert.ok(ch20.includes(t), t);
    assert.equal(right('opt-ch20-s3-g1'), '2 口微台');
  });
  test('Ch21：跌 815 點追繳、跌約 2,629 點強制平倉 = (原始 − 維持 / 原始 × 75%) ÷ 200', () => {
    const ch21 = section('ch21');
    assert.match(ch21, /−\$163,000 → 跌 815 點/);
    assert.match(ch21, /−\$525,750 → 跌約 2,629 點/);
    assert.doesNotMatch(ch21, /結算保證金[^。]{0,20}強制平倉/);
    const { initial, maint } = MS.CONTRACTS.TX;
    assert.equal((initial - maint) / 200, 815);
    assert.equal(Math.round(initial * (1 - MS.LIQUIDATION_RATIO) / 200), 2629);
    assert.equal(right('opt-ch21-s2-g2'), '4–6 倍');
  });
  test('Ch20：保證金表標明資料日期與查詢日期，三契約比例 1 : 1/4 : 1/20', () => {
    assert.match(ch20, /2026-08-12/); assert.match(ch20, /2026-12-30/); assert.match(ch20, /NT\$701,000/);
    assert.equal(701000 / 4, 175250); assert.equal(701000 / 20, 35050);
  });
  test('台股期貨章節與案例不再殘留舊的示意數字（指數 20,000、保證金 184,000）', () => {
    for (const id of ['ch19', 'ch20', 'ch21', 'ch22', 'ch23', 'ch24', 'ch25', 'ch26'])
      assert.doesNotMatch(section(id).replace(/= 20,000 點（50%）|NT\$20,000/g, ''), /(?<![\d,])(20,000|20,050|20,1[05]0|19,950|184,000)(?!\d)/, id);
    assert.doesNotMatch(section('cases'), /指數 (20,000|19,800)|NT\$138k/);
  });
});

describe('Ch16 Iron Condor 實例（含情境 C 修正）', () => {
  const ch16 = section('ch16');
  test('最大獲利 $280、最大損失 $520、BE $475.20 / $524.80', () => {
    const credit = (3.2 - 1.8) * 100 + (2.9 - 1.5) * 100;
    assert.ok(Math.abs(credit - 280) < 1e-9);
    assert.match(ch16, /最大獲利：\$280/);
    assert.match(ch16, /最大損失：\$520/);
    assert.match(ch16, /下檔 break-even：\$475\.20/);
    assert.match(ch16, /上檔 break-even：\$524\.80/);
  });
  test('情境 C：$477 落在 short strike 與 BE 之間 → +$180（不是虧損）', () => {
    const pl = 280 - Math.max(478 - 477, 0) * 100;
    assert.equal(pl, 180);
    assert.match(ch16, /short strike 與 break-even 之間（如 \$477 \/ \$523）/);
    assert.match(ch16, /小幅賺 \+\$180/);
  });
});

describe('Ch9 Wheel 三輪年化、Ch23 年化基差、案例⑦', () => {
  test('Ch9：350 ÷ 3,800 × 365/105 ≈ 32%；550 ÷ 3,800 × 365/105 ≈ 50%', () => {
    const t = section('ch9');
    assert.match(t, /≈ 32%/); assert.match(t, /≈ 50%/);
    assert.equal(Math.round(350 / 3800 * 365 / 105 * 100), 32);
    assert.equal(Math.round(550 / 3800 * 365 / 105 * 100), 50);
  });
  test('Ch23：100 / 40,050 × 365/18 ≈ +5.06%', () => {
    assert.match(section('ch23'), /\+5\.06%/);
    assert.equal((100 / 40050 * 365 / 18 * 100).toFixed(2), '5.06');
  });
  const cases = section('cases');
  test('案例⑦：標題與內文年化基差同為 +11.0%（250 / 39,600 × 365/21）', () => {
    assert.equal((250 / 39600 * 365 / 21 * 100).toFixed(1), '11.0');
    assert.match(cases, /TX 年化基差 \+11\.0% · 真實期現套利執行/);
    assert.match(cases, /= \+11\.0% （觸發 > \+8% 門檻）/);
  });
  test('案例⑦：0050 用 200 萬 ÷ 0.95，毛利 = 基差收斂 170 點 × 50，扣成本後約打平', () => {
    const etf = 2.1e6; near(2e6 / 0.95, etf, 1e4);
    const cost = etf * (0.001425 * 2 + 0.001) + 60 + 80;
    near(cost, 8225, 1);
    assert.equal((39850 - 39780) * 50, 3500); near(3500 + 0.0025 * 0.95 * etf, 8500, 15);
    assert.match(cases, /買入 0050 約 NT\$210 萬/); assert.match(cases, /\+NT\$275/);
  });
  test('案例⑧：(440 − 474)×100 + 2,400 = −1,000（$600 已含在成本 $474）', () => {
    assert.equal((440 - 474) * 100 + 2400, -1000);
    assert.match(cases, /總計：約 -\$1,000/);
  });
  test('案例⑪：做空 SPY 的合成部位標為 Synthetic Short Stock', () => {
    assert.match(cases, /案例 ⑪ · Synthetic Short Stock 替代 IRA 限制/);
    assert.ok(!/Synthetic Long Stock 替代 IRA/.test(body));
  });
});

describe('Ch24 / Ch26 / Ch34 文字算式', () => {
  test('Ch24：Top10 − Top5 = 第 6–10 名', () => {
    assert.match(section('ch24'), /即「第 6–10 名」這層的部位/);
  });
  test('Ch26 Calendar：權利金與所列 IV（28% / 30%）一致；三情境 +380 / −90 / −270', () => {
    const t = section('ch26');
    near(bs(195, 195, 35, 0.28).price, 7.2, 0.1); near(bs(195, 195, 70, 0.3).price, 11, 0.1);
    near(bs(195, 195, 35, 0.3).price, 7.6, 0.1); near(bs(210, 195, 35, 0.3).price, 17.9, 0.1); near(bs(175, 195, 35, 0.3).price, 1.1, 0.1);
    assert.equal(720 + 760 - 1100, 380); assert.equal(720 - 1500 + 1790 - 1100, -90); assert.equal(720 + 110 - 1100, -270);
    assert.match(t, /近月收 \$720 \+ 遠月留值 \$760 − 遠月買價 \$1,100/); assert.match(t, /合計 -\$90/); assert.match(t, /= -\$270/);
  });
  test('Ch34 0-DTE IC：收 $300、最大虧損 (15−3)×100 = $1,200、BE 4987 / 5013、4:1', () => {
    const t = section('ch34');
    assert.equal((15 - 3) * 100, 1200);
    assert.match(t, /4990 − 3 = 4987/); assert.match(t, /5010 \+ 3 = 5013/);
    assert.equal(0.7 * 300 - 0.3 * 1200, -150); // 勝率 70% 仍負期望
  });
});

describe('2026-12 後續：原本的未決項目與通讀更正', () => {
  const cases = section('cases');
  test('案例② TSM Wheel 三輪總計 $2,080（$1,730 已含輪 1 的 $320），105 天 10.4%，年化約 36%', () => {
    assert.equal(320 + 410 + 350 + (180 - 170) * 100, 2080);
    near(2080 / 20000 * 365 / 105, 0.36, 0.005);
    assert.match(cases, /= \$2,080/); assert.doesNotMatch(cases, /\$2,400， 以/);
    assert.equal(right('opt-cases-s3-g1'), '10.4%');
  });
  test('Ch3 期權鏈表：四個報價都與同表假設（$145、IV 55%、35 DTE）一致', () => {
    const t = section('ch3');
    for (const [k, quoted, tol] of [[130, 19, 0.3], [145, 10, 0.3], [160, 4.5, 0.3], [180, 1.4, 0.1]]) {
      near(bs(145, k, 35, 0.55).price, quoted, tol);
      assert.match(t, new RegExp(`\\$${k} Call[^~]*~ \\$${quoted.toFixed(2).replace('.', '\\.')}`));
    }
  });
  test('案例① 加權 beta = 1.067 → 1.60 口（1 MTX + 3 TMF）；三個情境都只剩基差收斂 $8,000', () => {
    const beta = (120 * 1 + 80 * 1.05 + 60 * 1.2 + 40 * 1.1) / 300;
    near(beta, 1.067, 0.0005);
    near(3e6 * beta / 2e6, 1.6, 0.001);
    const fut = s => (40100 - s) * (50 + 3 * 10);
    for (const s of [42000, 40000, 36000]) near(3.2e6 * (s / 40000 - 1) + fut(s), 8000, 1);
    assert.equal(fut(42000), -152000); assert.equal(fut(40000), 8000); assert.equal(fut(36000), 328000);
    assert.match(cases, /加權 beta ≈ 1\.07/); assert.equal(cases.match(/淨 \+\$8,000/g).length, 3);
  });
  test('Ch14：theta 與權利金來自同一個 IV（55%）；IV crush 例子價格可重算', () => {
    const o = bs(145, 145, 35, 0.55);
    near(o.price, 10, 0.2);
    near(bs(145, 145, 7, 1.1).price, 8.9, 0.1);
    near(bs(152, 145, 6, 0.4).price, 7.8, 0.1);
    assert.equal(right('opt-ch14-s1-g1'), '$210');
  });
  test('Ch13：落在 ±EM 內的機率約 58%，不是 68%', () => {
    const p = 2 * Math2.normCDF(Math.sqrt(2 / Math.PI)) - 1;
    near(p, 0.575, 0.001);
    const t = section('ch13');
    assert.match(t, /58%/); assert.doesNotMatch(t, /68%（1σ）落在 ±EM/);
    assert.match(quiz('opt-ch13-s1-g1').explanation, /58%/);
  });
  test('Ch18：1σ ≈ $46、EM ≈ $37，與跨式成本 $36 同一口徑', () => {
    const sd = 200 * 0.8 * Math.sqrt(30 / 365);
    near(sd, 46, 0.2); near(sd * Math.sqrt(2 / Math.PI), 37, 0.5);
    assert.match(section('ch18'), /±\$37/);
  });
  test('Ch26：未折扣手續費下，18 天期現套利成本 NT$8,225 > 毛利，打平要約 165 點（年化 +8.3%）', () => {
    const cost = 2.1e6 * (0.001425 * 2 + 0.001) + 60 + 80;
    near(cost, 8225, 1); assert.ok(cost > 130 * 50);
    near(cost / 50 / 40000 / (18 / 365) * 100, 8.3, 0.05);
    assert.match(section('ch26'), /NT\$8,225/);
    assert.match(quiz('opt-ch26-03').explanation, /0\.285%/);
  });
  test('Ch30：跌到 $80 兩邊都含權利金（CC −$6,050、PMCC 最多 −$5,050）', () => {
    const t = section('ch30');
    assert.equal((80 - 145) * 100 + 450, -6050); assert.equal(-5500 + 450, -5050);
    assert.match(t, /-\$6,050/); assert.match(t, /-\$5,050/);
  });
  test('Ch33：Risk Reversal 與 Jade Lizard 的損益算式', () => {
    const t = section('ch33');
    assert.equal((180 - 165) * 100 - 350 + 320, 1470); assert.match(t, /\+\$1,470/);
    assert.equal(320 + 450 - 260, 510); assert.match(t, /\$1,000 - \$510 = \$490/);
  });
  test('Ch34：0-DTE ATM gamma 倍數 = √(35 天 ÷ 剩餘時間)（25 個交易日）', () => {
    const k = h => Math.sqrt(25 * 6.5 / h);
    near(k(6.5), 5, 0.01); near(k(1), 12.7, 0.1); assert.ok(k(1 / 60) > 90 && k(4 / 60) < 50);
  });
  test('Ch10：1 DTE 對 30 DTE 的 ATM gamma 約 5.5 倍', () => {
    near(bs(145, 145, 1, 0.55).gamma / bs(145, 145, 30, 0.55).gamma, 5.5, 0.1);
  });
  test('案例④：3 口 MTX 跌 8% 風險指標約 9%；補 15 萬後約 37%；同樣的錢只做 1 口仍高於維持保證金', () => {
    const { initial, maint } = MS.CONTRACTS.MTX, dep = 3 * initial;
    assert.equal(dep, 525750);
    const eq = dep - 3 * 3200 * 50;
    assert.equal(eq, 45750); near(eq / dep, 0.087, 0.001); near((eq + 150000) / dep, 0.372, 0.001);
    assert.equal(3 * (40000 - 37120) * 50, 432000);
    assert.equal(dep - 3200 * 50, 365750); assert.ok(dep - 3200 * 50 > maint);
    assert.match(cases, /NT\$366k，高於維持保證金 NT\$134,500/);
  });
  test('台股個人期貨損益不計入基本所得額；IRA 不能裸賣 call', () => {
    assert.match(section('ch19'), /也不計入基本所得額/);
    assert.equal(right('opt-ch32-s3-g1'), '買 SPY put 或 bear put spread');
  });
  test('舊版羅馬數字 Part 編號不再出現（現在是 Part 1–7）', () => {
    assert.doesNotMatch(body, /Part [ⅠⅡⅢⅣⅤⅥⅦⅧ]/);
  });
});
