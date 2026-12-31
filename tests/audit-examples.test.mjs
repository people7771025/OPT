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
  test('Ch20：三契約槓桿 ≈ 22 倍（4,000,000 ÷ 184,000）', () => {
    assert.match(ch20, /22 倍/);
    assert.equal(Math.round(20000 * 200 / MS.CONTRACTS.TX.initial), 22);
  });
  test('Ch21：跌 215 點追繳、跌 690 點強制平倉 = (原始 − 維持 / 原始 × 25%) ÷ 200', () => {
    const ch21 = section('ch21');
    assert.match(ch21, /−\$43,000 → 跌 215 點/);
    assert.match(ch21, /−\$138,000 → 跌 690 點/);
    assert.doesNotMatch(ch21, /結算保證金[^。]{0,20}強制平倉/);
    const { initial, maint } = MS.CONTRACTS.TX;
    assert.equal((initial - maint) / 200, 215);
    assert.equal(initial * (1 - MS.LIQUIDATION_RATIO) / 200, 690);
  });
  test('Ch20：列出期交所 2026-08-12 的正式保證金，並說明示意表不是現值', () => {
    assert.match(ch20, /2026-08-12/); assert.match(ch20, /NT\$701,000/); assert.match(ch20, /不是現在的保證金/);
    assert.equal(701000 / 4, 175250); assert.equal(701000 / 20, 35050);
    assert.equal(Math.round(35000 * 200 / 701000), 10);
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
  test('Ch23：50 / 20,050 × 365/18 ≈ +5.06%', () => {
    assert.match(section('ch23'), /\+5\.06%/);
    assert.equal((50 / 20050 * 365 / 18 * 100).toFixed(2), '5.06');
  });
  const cases = section('cases');
  test('案例⑦：標題與內文年化基差同為 +10.9%（125 / 19,800 × 365/21）', () => {
    assert.equal(Math.floor(125 / 19800 * 365 / 21 * 1000) / 10, 10.9);
    assert.match(cases, /TX 年化基差 \+10\.9% · 真實期現套利執行/);
    assert.match(cases, /= \+10\.9% （觸發 > \+8% 門檻）/);
  });
  test('案例⑦：0050 用 200 萬 ÷ 0.95，毛利 = 基差收斂 85 點 × 100，扣成本後約打平', () => {
    const etf = 2.1e6; near(2e6 / 0.95, etf, 1e4);
    const cost = etf * (0.001425 * 2 + 0.001) + 200;
    near(cost, 8285, 1);
    near(3500 + 0.0025 * 0.95 * etf, 8500, 15);
    assert.match(cases, /買入 0050 約 NT\$210 萬/); assert.match(cases, /\+NT\$215/);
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
  test('案例① 加權 beta = 1.067 → 3.20 口；三個情境含基差收斂', () => {
    const beta = (120 * 1 + 80 * 1.05 + 60 * 1.2 + 40 * 1.1) / 300;
    near(beta, 1.067, 0.0005);
    near(3e6 * beta / 1e6, 3.2, 0.001);
    const fut = s => (20050 - s) * 50 * 3;
    assert.equal(3e6 * 0.05 * 1.0666667 + fut(21000) > 17000, true);
    assert.equal(fut(21000), -142500); assert.equal(fut(20000), 7500); assert.equal(fut(18000), 307500);
    assert.match(cases, /加權 beta ≈ 1\.07/); assert.match(cases, /淨 \+\$17\.5k/); assert.match(cases, /淨 −\$12\.5k/);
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
  test('Ch26：未折扣手續費下，18 天期現套利成本 NT$4,143 > 毛利，打平要約 83 點（年化 +8.4%）', () => {
    const cost = 1.05e6 * (0.001425 * 2 + 0.001) + 100;
    near(cost, 4143, 1); assert.ok(cost > 65 * 50);
    near(cost / 50 / 20000 / (18 / 365) * 100, 8.4, 0.05);
    assert.match(section('ch26'), /NT\$4,143/);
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
  test('案例④：同樣 NT$138k 只做 1 口，跌 8% 仍高於維持保證金', () => {
    const eq = 138000 - 1600 * 50;
    assert.equal(eq, 58000); assert.ok(eq > MS.CONTRACTS.MTX.maint);
  });
  test('台股個人期貨損益不計入基本所得額；IRA 不能裸賣 call', () => {
    assert.match(section('ch19'), /也不計入基本所得額/);
    assert.equal(right('opt-ch32-s3-g1'), '買 SPY put 或 bear put spread');
  });
  test('舊版羅馬數字 Part 編號不再出現（現在是 Part 1–7）', () => {
    assert.doesNotMatch(body, /Part [ⅠⅡⅢⅣⅤⅥⅦⅧ]/);
  });
});
