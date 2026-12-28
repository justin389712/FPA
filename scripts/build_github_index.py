import hashlib
import json
from datetime import date as _date
import os
import zipfile
from pathlib import Path

INTER = Path(__file__).resolve().parent
OUT = INTER.parent
OUT.mkdir(parents=True, exist_ok=True)

with open(INTER / 'market_data.json', 'r', encoding='utf-8') as f:
    mdata = json.load(f)

engine_js = (INTER / 'engine.js').read_text(encoding='utf-8')
parsers_js = (INTER / 'parsers.js').read_text(encoding='utf-8')
charts_js = (INTER / 'charts.js').read_text(encoding='utf-8')
app_js = (INTER / 'app.js').read_text(encoding='utf-8')

# ============================================================================
# 1. 经过官方基金公司核验的独立底库 (OFFICIAL_CATALOG)
# 逐字段记录 value, source, asOf, currency, scope；未核实字段不填（显示“—”）
# ============================================================================
def fld(value, source, as_of, currency, scope, note=''):
    return {'value': value, 'source': source, 'asOf': as_of, 'currency': currency, 'scope': scope, 'note': note}

OFFICIAL_CATALOG = {
    'PIMINIA ID': {
        'strategyNote': '全球多板块收益债券基金（PIMCO GIS UCITS，Institutional USD Accumulation 份额）',
        'fields': {
            'name': fld('PIMCO GIS Income Fund Institutional USD Accumulation', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '份额级'),
            'ticker': fld('PIMINIA ID', 'Bloomberg Ticker via OpenFIGI (IE00B87KCF77)', '2026-12-24', 'USD', '份额级'),
            'isinCusip': fld('IE00B87KCF77', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '份额级'),
            'manager': fld('Daniel J. Ivascyn (30 Nov 2012), Joshua Anderson (30 Jul 2018), Alfred T. Murata (30 Nov 2012)', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '基金级'),
            'shareClass': fld('Institutional', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '份额级'),
            'fundInceptionDate': fld('2012-11-30', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '基金级'),
            'shareInceptionDate': fld('2012-11-30', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '份额级'),
            'aum': fld('86.60bn GBP (As of Nov 30 2026)', 'FT Markets Data (IE00B87KCF77:USD)', '2026-11-30', 'GBP', '基金级'),
            'expenseRatio': fld('0.55%', 'FT Markets Data (IE00B87KCF77:USD)', '2026-12-24', 'USD', '份额级'),
            'morningstarRating': fld('★★★★★ (5/5)', 'FT Markets Data (Morningstar Overall)', '2026-12-24', 'USD', '份额级')
        }
    },
    'FFGSYAU LX': {
        'strategyNote': '全球短久期收益债券基金（Fidelity Funds SICAV UCITS，Y-Acc-USD 份额）',
        'fields': {
            'name': fld('Fidelity Funds - Global Short Duration Income Fund Y-Acc-USD', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '份额级'),
            'ticker': fld('FFGSYAU LX', 'Bloomberg Ticker via OpenFIGI (LU1797663371)', '2026-12-24', 'USD', '份额级'),
            'isinCusip': fld('LU1797663371', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '份额级'),
            'manager': fld('James Durance (01 Feb 2022), Timothy Foster (01 Jan 2019), Peter Khan (01 Feb 2022)', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '基金级'),
            'shareClass': fld('Y', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '份额级'),
            'fundInceptionDate': fld('2018-03-28', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '基金级'),
            'shareInceptionDate': fld('2018-03-28', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '份额级'),
            'aum': fld('2.67bn GBP (As of Nov 30 2026)', 'FT Markets Data (LU1797663371:USD)', '2026-11-30', 'GBP', '基金级'),
            'expenseRatio': fld('0.65%', 'FT Markets Data (LU1797663371:USD)', '2026-12-24', 'USD', '份额级'),
            'morningstarRating': fld('★★★★★ (5/5)', 'FT Markets Data (Morningstar Overall)', '2026-12-24', 'USD', '份额级')
        }
    },
    'TAIOIAU HK': {
        'strategyNote': '泰康开泰海外短债基金（香港注册开放式债券基金，I 类美元累积份额）',
        'fields': {
            'name': fld('Taikang Kaitai Ovrs Shrt Tnor Bd I $ Acc', 'Yahoo Finance (0P0001C16M)', '2026-12-22', 'USD', '份额级'),
            'ticker': fld('TAIOIAU HK', 'Bloomberg Ticker via OpenFIGI (HK0000319639)', '2026-12-22', 'USD', '份额级'),
            'isinCusip': fld('HK0000319639\n0P0001C16M (M*)', 'Yahoo Finance / OpenFIGI', '2026-12-22', 'USD', '份额级'),
            'manager': fld('Taikang Asset Management (Hong Kong) Co. Ltd.', 'Yahoo Finance / Fund Profile', '2026-12-22', 'USD', '基金级'),
            'shareClass': fld('I', 'Yahoo Finance / Fund Name', '2026-12-22', 'USD', '份额级'),
            'shareInceptionDate': fld('2019-01-02', 'Yahoo Finance (First NAV Date)', '2026-12-22', 'USD', '份额级')
        }
    },
    'SPYM': {
        'strategyNote': '跟踪标普 500 指数（State Street SPDR Portfolio 低费率 ETF，原代码 SPLG，非 UCITS）',
        'fields': {
            'name': fld('State Street SPDR Portfolio S&P 500 ETF', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'ticker': fld('SPYM', 'ssga.com (NYSE Arca)', '2026-12-10', 'USD', '份额级'),
            'isinCusip': fld('US78464A8541\n78464A854', 'ssga.com 官方产品页', '2026-12-10', 'USD', '份额级'),
            'manager': fld('SSGA Funds Management, Inc.', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ssga.com 官方产品页', '2026-12-10', 'USD', '份额级'),
            'fundInceptionDate': fld('2005-11-08', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'shareInceptionDate': fld('2005-11-08', 'ssga.com (NYSE Arca 上市日)', '2026-12-10', 'USD', '份额级'),
            'aum': fld('USD 177.41 B', 'ssga.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld(None, 'ssga.com 官方页未单列管理费', '2026-12-10', 'USD', '基金级', '官网仅披露 Gross Expense Ratio'),
            'expenseRatio': fld('0.02%', 'ssga.com (Gross Expense Ratio)', '2026-12-10', 'USD', '基金级')
        }
    },
    'QQQM': {
        'strategyNote': '跟踪纳斯达克 100 指数（Invesco 低费率 ETF，非 UCITS）',
        'fields': {
            'name': fld('Invesco NASDAQ 100 ETF', 'invesco.com 官方产品页', '2026-12-07', 'USD', '基金级'),
            'ticker': fld('QQQM', 'invesco.com (Nasdaq)', '2026-12-07', 'USD', '份额级'),
            'isinCusip': fld('US46138G6492\n46138G649', 'invesco.com 官方产品页', '2026-12-07', 'USD', '份额级'),
            'manager': fld('Invesco Capital Management LLC', 'invesco.com 官方产品页', '2026-12-07', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'invesco.com 官方产品页', '2026-12-07', 'USD', '份额级'),
            'fundInceptionDate': fld('2020-10-13', 'invesco.com 官方产品页', '2026-12-07', 'USD', '基金级'),
            'shareInceptionDate': fld('2020-10-13', 'invesco.com (Nasdaq 上市日)', '2026-12-07', 'USD', '份额级'),
            'aum': fld('USD 106.38 B', 'invesco.com (Market Value)', '2026-12-07', 'USD', '基金级'),
            'managementFee': fld('0.15%', 'invesco.com 官方产品页', '2026-12-07', 'USD', '基金级'),
            'expenseRatio': fld('0.15%', 'invesco.com (Total/Net Expense Ratio)', '2026-12-07', 'USD', '基金级')
        }
    },
    'URTH': {
        'strategyNote': '跟踪 MSCI 全球发达市场指数（iShares 美国上市 ETF，非 UCITS）',
        'fields': {
            'name': fld('iShares MSCI World ETF', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('URTH', 'ishares.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US4642863926\n464286392', 'ishares.com / TradingView', '2026-12-09', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('2012-01-10', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('2012-01-10', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 9.64 B', 'TradingView / ishares.com', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld(None, 'ishares.com 官方页披露 Expense Ratio', '2026-12-09', 'USD', '基金级'),
            'expenseRatio': fld('0.24%', 'ishares.com (Prospectus Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    },
    'IEMG': {
        'strategyNote': '跟踪 MSCI 新兴市场可投资市场指数（iShares Core 低费率 ETF，覆盖大中小盘，非 UCITS）',
        'fields': {
            'name': fld('iShares Core MSCI Emerging Markets ETF', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('IEMG', 'ishares.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US46434G1031\n46434G103', 'ishares.com / ETFatlas', '2026-12-09', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('2012-10-18', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('2012-10-18', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 141.34 B', 'ishares.com (Net Assets)', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld('0.09%', 'ishares.com Fact Sheet', '2026-09-30', 'USD', '基金级'),
            'expenseRatio': fld('0.09%', 'ishares.com (Prospectus Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    },
    'EFA': {
        'strategyNote': '跟踪 MSCI EAFE 指数（美国与加拿大以外发达市场大中盘股票，iShares ETF，非 UCITS）',
        'fields': {
            'name': fld('iShares MSCI EAFE ETF', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('EFA', 'ishares.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US4642874659\n464287465', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('2001-08-14', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('2001-08-14', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 76.00 B', 'ishares.com (Net Assets)', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld(None, 'ishares.com 官方页披露 Expense Ratio', '2026-12-09', 'USD', '基金级'),
            'expenseRatio': fld('0.31%', 'ishares.com (Prospectus Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    },
    'GLD': {
        'strategyNote': '实物黄金支持信托 ETF，跟踪现货黄金价格表现（扣除费用，非 UCITS）',
        'fields': {
            'name': fld('SPDR Gold Shares', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'ticker': fld('GLD', 'ssga.com (NYSE Arca)', '2026-12-10', 'USD', '份额级'),
            'isinCusip': fld('US78463V1070\n78463V107', 'ssga.com 官方产品页', '2026-12-10', 'USD', '份额级'),
            'manager': fld('World Gold Trust Services, LLC (Sponsor)', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'shareClass': fld('ETF Trust Shares', 'ssga.com 官方产品页', '2026-12-10', 'USD', '份额级'),
            'fundInceptionDate': fld('2004-11-18', 'ssga.com 官方产品页', '2026-12-10', 'USD', '基金级'),
            'shareInceptionDate': fld('2004-11-18', 'ssga.com (NYSE Arca 上市日)', '2026-12-10', 'USD', '份额级'),
            'aum': fld('USD 123.86 B', 'ssga.com 官方产品页', '2026-12-04', 'USD', '基金级'),
            'managementFee': fld(None, 'ssga.com 官方页未单列管理费', '2026-12-10', 'USD', '基金级'),
            'expenseRatio': fld('0.40%', 'ssga.com (Gross Expense Ratio)', '2026-12-10', 'USD', '基金级')
        }
    },
    'EEM': {
        'strategyNote': '跟踪 MSCI 新兴市场指数（iShares 美国上市 ETF，非 UCITS）',
        'fields': {
            'name': fld('iShares MSCI Emerging Markets ETF', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('EEM', 'ishares.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US4642872349\n464287234', 'ishares.com / ETFatlas', '2026-12-09', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('2003-04-07', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('2003-04-07', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 27.34 B', 'blackrock.com / ishares.com', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld(None, 'ishares.com 官方页披露 Expense Ratio', '2026-12-09', 'USD', '基金级'),
            'expenseRatio': fld('0.72%', 'ishares.com (Prospectus Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    },
    'SPY': {
        'strategyNote': '跟踪标普 500 指数（美国上市 ETF Trust，非 UCITS）',
        'fields': {
            'name': fld('State Street SPDR S&P 500 ETF Trust', 'ssga.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('SPY', 'ssga.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US78462F1030\n78462F103', 'ssga.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'manager': fld('State Street Global Advisors Trust Company', 'ssga.com (Trustee)', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Trust Shares', 'ssga.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('1993-01-22', 'ssga.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('1993-01-22', 'ssga.com (NYSE Arca 上市日)', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 768.98 B', 'ssga.com 官方产品页', '2026-12-08', 'USD', '基金级'),
            'managementFee': fld(None, 'ssga.com 官方页未单列管理费', '2026-12-09', 'USD', '基金级', '官网仅披露 Gross/Net Expense Ratio'),
            'expenseRatio': fld('0.0945%', 'ssga.com (Gross/Net Expense Ratio)', '2026-11-30', 'USD', '基金级')
        }
    },
    'VTSAX': {
        'strategyNote': '美国全市场开放式共同基金（Admiral Shares，非 UCITS）',
        'fields': {
            'name': fld('Vanguard Morningstar Total Stock Market Index Fund Admiral Shares', 'investor.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'ticker': fld('VTSAX', 'investor.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'isinCusip': fld('-\n922908728', 'investor.vanguard.com (ISIN未列示)', '2026-12-08', 'USD', '份额级'),
            'manager': fld('The Vanguard Group, Inc.', 'investor.vanguard.com', '2026-12-08', 'USD', '基金级'),
            'shareClass': fld('Admiral Shares', 'investor.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'fundInceptionDate': fld(None, '本次抓取 Vanguard 官网页仅披露份额成立日', '2026-12-08', 'USD', '基金级', '未核实基金级成立日，不以其他份额替代'),
            'shareInceptionDate': fld('2000-11-13', 'investor.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'aum': fld('USD 1.8 T', 'investor.vanguard.com', '2026-11-30', 'USD', '基金级'),
            'managementFee': fld(None, 'investor.vanguard.com 未单列管理费', '2026-12-08', 'USD', '份额级'),
            'expenseRatio': fld('0.04%', 'investor.vanguard.com (Expense Ratio)', '2026-04-28', 'USD', '份额级')
        }
    },
    'VOO': {
        'strategyNote': '跟踪标普 500 指数（Vanguard 500 Index Fund 的 ETF 份额，非 UCITS）',
        'fields': {
            'name': fld('Vanguard S&P 500 ETF', 'advisors.vanguard.com', '2026-12-09', 'USD', '份额级'),
            'ticker': fld('VOO', 'advisors.vanguard.com', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('-\n922908363', 'advisors.vanguard.com', '2026-12-09', 'USD', '份额级'),
            'manager': fld('The Vanguard Group, Inc.', 'advisors.vanguard.com', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'advisors.vanguard.com', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('1976-08-31', 'corporate.vanguard.com (Vanguard 500 Index Fund)', '2026-04-02', 'USD', '基金级'),
            'shareInceptionDate': fld('2010-09-07', 'advisors.vanguard.com', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 1,727.0 B', 'advisors.vanguard.com', '2026-11-30', 'USD', '基金级'),
            'managementFee': fld(None, 'advisors.vanguard.com 未单列管理费', '2026-12-09', 'USD', '份额级'),
            'expenseRatio': fld('0.03%', 'advisors.vanguard.com (Expense Ratio)', '2026-04-28', 'USD', '份额级')
        }
    },
    'IVV': {
        'strategyNote': '跟踪标普 500 指数（iShares 美国上市 ETF，非 UCITS）',
        'fields': {
            'name': fld('iShares Core S&P 500 ETF', 'ishares.com Fact Sheet', '2026-09-30', 'USD', '基金级'),
            'ticker': fld('IVV', 'ishares.com (NYSE Arca)', '2026-09-30', 'USD', '份额级'),
            'isinCusip': fld('US4642872000\n464287200', 'ishares.com', '2026-12-08', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com', '2026-09-30', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com', '2026-09-30', 'USD', '份额级'),
            'fundInceptionDate': fld('2000-05-15', 'ishares.com', '2026-11-30', 'USD', '基金级'),
            'shareInceptionDate': fld('2000-05-15', 'ishares.com', '2026-11-30', 'USD', '份额级'),
            'aum': fld('USD 829.39 B', 'ishares.com', '2026-11-30', 'USD', '基金级'),
            'managementFee': fld('0.03%', 'ishares.com Fact Sheet', '2026-09-30', 'USD', '基金级'),
            'expenseRatio': fld('0.03%', 'ishares.com Fact Sheet', '2026-09-30', 'USD', '基金级')
        }
    },
    'AGG': {
        'strategyNote': '跟踪彭博美国综合投资级债券指数（iShares Core ETF，按月派息，非 UCITS）',
        'fields': {
            'name': fld('iShares Core U.S. Aggregate Bond ETF', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('AGG', 'ishares.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US4642872265\n464287226', 'ishares.com / ETFatlas', '2026-12-09', 'USD', '份额级'),
            'manager': fld('BlackRock Fund Advisors (iShares)', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('2003-09-22', 'ishares.com 官方产品页', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('2003-09-22', 'ishares.com 官方产品页', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 138.47 B', 'ishares.com / blackrock.com', '2026-12-09', 'USD', '基金级'),
            'managementFee': fld(None, 'ishares.com 官方页披露 Expense Ratio', '2026-12-09', 'USD', '基金级'),
            'expenseRatio': fld('0.03%', 'ishares.com (Prospectus Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    },
    'BND': {
        'strategyNote': '跟踪彭博美国综合浮调债券指数（Vanguard ETF，非 UCITS）',
        'fields': {
            'name': fld('Vanguard Total Bond Market ETF', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'ticker': fld('BND', 'advisors.vanguard.com (NASDAQ)', '2026-12-08', 'USD', '份额级'),
            'isinCusip': fld('-\n921937835', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'manager': fld('The Vanguard Group, Inc.', 'advisors.vanguard.com', '2026-12-08', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'fundInceptionDate': fld(None, '本次抓取 Vanguard 官网页仅披露 ETF 份额成立日', '2026-12-08', 'USD', '基金级'),
            'shareInceptionDate': fld('2007-04-03', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'aum': fld('USD 400.2 B', 'advisors.vanguard.com', '2026-11-30', 'USD', '基金级'),
            'managementFee': fld(None, 'advisors.vanguard.com 未单列管理费', '2026-12-08', 'USD', '份额级'),
            'expenseRatio': fld('0.03%', 'advisors.vanguard.com', '2026-04-28', 'USD', '份额级')
        }
    },
    'QQQ': {
        'strategyNote': '跟踪纳斯达克 100 指数（Invesco ETF Trust，非 UCITS）',
        'fields': {
            'name': fld('Invesco QQQ Trust, Series 1', 'invesco.com', '2026-12-08', 'USD', '基金级'),
            'ticker': fld('QQQ', 'invesco.com (Nasdaq)', '2026-12-08', 'USD', '份额级'),
            'isinCusip': fld('US46090E1038\n46090E103', 'invesco.com', '2026-12-08', 'USD', '份额级'),
            'manager': fld('Invesco Capital Management LLC', 'invesco.com', '2026-12-08', 'USD', '基金级'),
            'shareClass': fld('ETF Trust Shares', 'invesco.com', '2026-12-08', 'USD', '份额级'),
            'fundInceptionDate': fld('1999-03-10', 'invesco.com', '2026-12-08', 'USD', '基金级'),
            'shareInceptionDate': fld('1999-03-10', 'invesco.com', '2026-12-08', 'USD', '份额级'),
            'aum': fld('USD 453.36 B', 'invesco.com (Market Value)', '2026-12-08', 'USD', '基金级'),
            'managementFee': fld('0.18%', 'invesco.com', '2026-12-08', 'USD', '基金级'),
            'expenseRatio': fld('0.18%', 'invesco.com (Total/Net Expense Ratio)', '2026-12-08', 'USD', '基金级')
        }
    },
    'VTI': {
        'strategyNote': '跟踪晨星美国全市场指数（Vanguard ETF，非 UCITS）',
        'fields': {
            'name': fld('Vanguard Morningstar Total Stock Market ETF', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'ticker': fld('VTI', 'advisors.vanguard.com (NYSE Arca)', '2026-12-08', 'USD', '份额级'),
            'isinCusip': fld('-\n922908769', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'manager': fld('The Vanguard Group, Inc.', 'advisors.vanguard.com', '2026-12-08', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'fundInceptionDate': fld(None, '本次抓取 Vanguard 官网页仅披露 ETF 份额成立日', '2026-12-08', 'USD', '基金级'),
            'shareInceptionDate': fld('2001-05-24', 'advisors.vanguard.com', '2026-12-08', 'USD', '份额级'),
            'aum': fld('USD 1,773.2 B', 'advisors.vanguard.com', '2026-11-30', 'USD', '基金级'),
            'managementFee': fld(None, 'advisors.vanguard.com 未单列管理费', '2026-12-08', 'USD', '份额级'),
            'expenseRatio': fld('0.03%', 'advisors.vanguard.com', '2026-04-28', 'USD', '份额级')
        }
    },
    'XLE': {
        'strategyNote': '跟踪标普 500 能源精选行业指数（State Street SPDR ETF，非 UCITS）',
        'fields': {
            'name': fld('State Street Energy Select Sector SPDR ETF', 'ssga.com', '2026-12-09', 'USD', '基金级'),
            'ticker': fld('XLE', 'ssga.com (NYSE Arca)', '2026-12-09', 'USD', '份额级'),
            'isinCusip': fld('US81369Y5069\n81369Y506', 'ssga.com', '2026-12-09', 'USD', '份额级'),
            'manager': fld('SSGA Funds Management, Inc.', 'ssga.com', '2026-12-09', 'USD', '基金级'),
            'shareClass': fld('ETF Shares', 'ssga.com', '2026-12-09', 'USD', '份额级'),
            'fundInceptionDate': fld('1998-12-16', 'ssga.com', '2026-12-09', 'USD', '基金级'),
            'shareInceptionDate': fld('1998-12-22', 'ssga.com (NYSE Arca 上市日)', '2026-12-09', 'USD', '份额级'),
            'aum': fld('USD 39.68 B', 'ssga.com', '2026-12-08', 'USD', '基金级'),
            'managementFee': fld(None, 'ssga.com 官方页未单列管理费', '2026-12-09', 'USD', '基金级'),
            'expenseRatio': fld('0.08%', 'ssga.com (Gross Expense Ratio)', '2026-12-09', 'USD', '基金级')
        }
    }
}

# ============================================================================
# 2. 构建共享 datePool 压缩行情数据结构
# ============================================================================
with open(INTER / 'ken_french_rf_daily.json', 'r', encoding='utf-8') as f:
    kf_data = json.load(f)

all_dates = set()
for sym, sObj in mdata['series'].items():
    for d, _ in sObj['rows']:
        all_dates.add(d)
for d, _ in kf_data['rows']:
    all_dates.add(d)
date_pool = sorted(all_dates)
date_to_idx = {d: i for i, d in enumerate(date_pool)}

def convert_yield_to_tri_rows(rows):
    if not rows:
        return []
    tri = [[rows[0][0], 100.0]]
    d_prev = _date.fromisoformat(rows[0][0])
    for i in range(1, len(rows)):
        d_cur = _date.fromisoformat(rows[i][0])
        dt_days = max(0, (d_cur - d_prev).days)
        y_prev = max(0.0, float(rows[i - 1][1])) / 100.0
        cur_v = tri[-1][1] * ((1.0 + y_prev) ** (dt_days / 365.25))
        tri.append([rows[i][0], round(cur_v, 6)])
        d_prev = d_cur
    return tri

def pack_series(sym, convert_yield_tri=False):
    sObj = mdata['series'][sym]
    rows = convert_yield_to_tri_rows(sObj['rows']) if convert_yield_tri else sObj['rows']
    idx_arr = [date_to_idx[d] for d, _ in rows]
    val_arr = [round(v, 6) for _, v in rows]
    return idx_arr, val_arr, sObj

default_funds = {}
for sym in ['SPY', 'QQQ', 'FFGSYAU LX', 'PIMINIA ID', 'GLD']:
    idx_arr, val_arr, sObj = pack_series(sym)
    off = OFFICIAL_CATALOG[sym]
    is_ucits_ft = (sObj.get('dataSourceKind') == 'ft')
    ft_sym_lbl = sObj.get('ftSymbol') or sym
    default_funds[sym] = {
        'id': sym,
        'ticker': sym,
        'bbgTicker': sym,
        'name': off['fields']['name']['value'],
        'currency': sObj['currency'],
        'returnBasis': 'FT Markets Data (Close / NAV)' if is_ucits_ft else 'Adjusted Close (含分红再投资总回报)',
        'source': f'FT Markets Data ({ft_sym_lbl})' if is_ucits_ft else 'Yahoo Finance Chart API v8 (1d, Adjusted Close)',
        'sourceKind': 'ft' if is_ucits_ft else 'yahoo',
        'ftSymbol': sObj.get('ftSymbol') if is_ucits_ft else None,
        'isUcits': is_ucits_ft,
        'asOf': sObj['end'],
        'isImported': False,
        'idxArr': idx_arr,
        'valArr': val_arr
    }

preloaded_pool = {}
for sym in ['EFA', 'EEM', 'AGG', 'TAIOIAU HK', 'BND', 'SPYM', 'QQQM', 'URTH', 'IEMG', 'VTSAX', 'VOO', 'IVV', 'VTI', 'XLE']:
    idx_arr, val_arr, sObj = pack_series(sym)
    off = OFFICIAL_CATALOG[sym]
    preloaded_pool[sym] = {
        'ticker': sym,
        'name': off['fields']['name']['value'],
        'currency': sObj['currency'],
        'returnBasis': 'Adjusted Close (含分红再投资总回报)',
        'source': 'Yahoo Finance Chart API v8 (1d, Adjusted Close)',
        'end': sObj['end'],
        'idxArr': idx_arr,
        'valArr': val_arr
    }

references = {}
ref_specs = [
    ('^SP500TR', 'S&P 500 Total Return Index', 'price', 1, 'Total Return Index (总回报指数)'),
    ('^GSPC', 'S&P 500 Price Index (Ex-Dividends)', 'price', 1, 'Price Index (价格指数，不含分红)'),
    ('VTI', 'Vanguard Total Stock Market ETF', 'price', 1, 'Adjusted Close (含分红再投资总回报)'),
    ('QQQ', 'Invesco QQQ Trust (Nasdaq-100 ETF)', 'price', 1, 'Adjusted Close (含分红再投资总回报)'),
    ('BND', 'Vanguard Total Bond Market ETF', 'price', 1, 'Adjusted Close (含分红再投资总回报)'),
    ('^IRX', 'US 13-Week Treasury Bill Total Return Index', 'price', 1, 'Total Return Index (Compounded from ^IRX Annualized Yield, Act/365.25)'),
    ('BIL', 'SPDR 1-3M 美债 ETF (RF代理，非无风险保证)', 'price', 1, 'Adjusted Close (ETF市价复权，仅作RF代理)')
]
for sym, cname, stype, rscale, basis in ref_specs:
    idx_arr, val_arr, sObj = pack_series(sym, convert_yield_tri=(sym == '^IRX'))
    references[sym] = {
        'id': sym,
        'ticker': sym,
        'name': cname,
        'currency': sObj['currency'],
        'seriesType': stype,
        'rateScale': rscale,
        'returnBasis': basis,
        'source': 'Yahoo Finance Chart API v8 (1d)',
        'asOf': sObj['end'],
        'isImported': False,
        'idxArr': idx_arr,
        'valArr': val_arr
    }

# 内置真实 Ken French Data Library 日频无风险利率 (期间收益小数)
references['FF_RF_DAILY'] = {
    'id': 'FF_RF_DAILY',
    'ticker': 'FF_RF_DAILY',
    'name': f"Ken French 日频 RF ({kf_data['start']}~{kf_data['end']})",
    'currency': 'USD',
    'seriesType': 'return',
    'rateScale': 1,
    'returnBasis': 'Ken French Daily RF (日简单期间无风险收益率，Dartmouth 原值/100)',
    'source': kf_data['source'],
    'asOf': kf_data['end'],
    'isImported': False,
    'idxArr': [date_to_idx[d] for d, _ in kf_data['rows']],
    'valArr': [v for _, v in kf_data['rows']]
}

INITIAL_STATE = {
    'version': '1.1.0',
    'theme': 'soft',
    'selectedFundIds': ['SPY', 'QQQ', 'FFGSYAU LX', 'PIMINIA ID', 'GLD'],
    'benchmarkId': '^SP500TR',
    'rfMode': 'series',
    'fixedRfRate': 0.04,
    'rfSeriesId': 'BIL',
    'marMode': 'fixed',
    'marRate': 0.0,
    'mainPeriod': '5Y',
    'mainCustomRange': None,
    'riskPeriod': '5Y',
    'riskCustomRange': None,
    'riskLayout': 'double',
    'monthlyFundId': 'FFGSYAU LX',
    'meta': {
        'dataSource': mdata['source'],
        'fetchedAtUtc': mdata['fetchedAtUtc'],
        'latestDate': mdata['series']['SPY']['end']
    },
    'datePool': date_pool,
    'funds': default_funds,
    'preloadedPool': preloaded_pool,
    'references': references,
    'officialCatalog': OFFICIAL_CATALOG
}

state_json = json.dumps(INITIAL_STATE, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')

CSS = r"""
:root {
  --bg: #f3f5f8;
  --surface: #ffffff;
  --surface-sub: #f8fafc;
  --border: #dfe5ee;
  --border-strong: #cbd5e1;
  --text: #0f172a;
  --text-sub: #475569;
  --text-muted: #64748b;
  --primary: #1d4ed8;
  --primary-hover: #1e40af;
  --primary-soft: #eff6ff;
  --pos: #15803d;
  --neg: #b91c1c;
  --warn-bg: #fef3c7;
  --warn-fg: #92400e;
  --grid-line: #e2e8f0;
  --axis-strong: #94a3b8;
  --shadow: 0 1px 3px rgba(15,23,42,0.06);
  --radius: 10px;
}
[data-theme="white"] {
  --bg: #ffffff;
  --surface: #ffffff;
  --surface-sub: #fafbfc;
  --border: #d8dee6;
  --shadow: none;
}
*, *::before, *::after {
  box-sizing: border-box;
  font-family: "Microsoft YaHei", "微软雅黑", sans-serif;
}
html, body {
  margin: 0; padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: "Microsoft YaHei", "微软雅黑", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  overflow-x: hidden;
  -webkit-font-smoothing: antialiased;
}
button, input, select, textarea, code, pre, kbd, samp, svg, text, tspan {
  font-family: "Microsoft YaHei", "微软雅黑", sans-serif;
}
#app {
  max-width: 1480px;
  margin: 0 auto;
  padding: 14px 18px 36px;
}
h1, h2, h3, h4 { margin: 0; font-weight: 600; color: var(--text); }
.topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 12px 16px; margin-bottom: 14px; box-shadow: var(--shadow);
}
.topbar-left { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.app-title { font-size: 18px; letter-spacing: -0.01em; }
.top-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill {
  font-size: 12px; color: var(--text-sub); background: var(--surface-sub);
  border: 1px solid var(--border); border-radius: 999px; padding: 2px 9px;
}
.topbar-actions { display: flex; flex-wrap: wrap; gap: 8px; }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  border-radius: 7px; border: 1px solid transparent; padding: 7px 12px;
  font-size: 13px; font-weight: 500; cursor: pointer; transition: all 0.15s;
  white-space: nowrap;
}
.btn-sm { padding: 5px 10px; font-size: 12px; }
.btn-primary { background: var(--primary); color: #fff; }
.btn-primary:hover { background: var(--primary-hover); }
.btn-secondary { background: var(--surface); color: var(--text); border-color: var(--border-strong); }
.btn-secondary:hover { background: var(--surface-sub); }
.btn-chip {
  background: var(--primary-soft); color: var(--primary); border: 1px solid #bfdbfe;
  border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer;
}
.btn-chip:hover { background: #dbeafe; }

.status-banner {
  padding: 9px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; border: 1px solid transparent;
}
.status-info { background: #eff6ff; color: #1e40af; border-color: #bfdbfe; }
.status-success { background: #f0fdf4; color: #166534; border-color: #bbf7d0; }
.status-warn { background: #fffbeb; color: #92400e; border-color: #fde68a; }
.status-error { background: #fef2f2; color: #991b1b; border-color: #fecaca; }

.card {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 16px; margin-bottom: 14px; box-shadow: var(--shadow); min-width: 0;
}
.subcard {
  background: var(--surface-sub); border: 1px solid var(--border); border-radius: 8px;
  padding: 12px; min-width: 0;
}
.subcard h3 { font-size: 14px; margin-bottom: 8px; }
.card-head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  flex-wrap: wrap; margin-bottom: 12px;
}
.card-head h2 { font-size: 15.5px; }
.card-sub { font-size: 12px; color: var(--text-muted); margin-top: 3px; }
.badge-warn {
  display: inline-block; background: var(--warn-bg); color: var(--warn-fg);
  padding: 1px 6px; border-radius: 4px; font-weight: 600; margin-left: 4px;
}
.badge-imp {
  display: inline-block; background: #ede9fe; color: #5b21b6;
  font-size: 11px; padding: 0 5px; border-radius: 4px; font-weight: 500;
}

/* Settings Panel */
.settings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.settings-full { grid-column: 1 / -1; }
.settings-block h3 { font-size: 14px; margin-bottom: 8px; color: var(--text); }
.fund-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.fund-chip {
  display: inline-flex; align-items: center; gap: 6px; background: var(--surface-sub);
  border: 1px solid var(--border); border-radius: 6px; padding: 4px 8px; font-size: 12.5px;
}
.chip-sub { font-size: 11px; color: var(--text-muted); }
.chip-del {
  background: none; border: none; color: var(--text-muted); font-size: 15px; cursor: pointer;
  padding: 0 2px; line-height: 1;
}
.chip-del:hover { color: var(--neg); }
.form-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.form-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-sub); }
.inline-pair { display: flex; gap: 6px; }
.quick-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
.muted-label { font-size: 12px; color: var(--text-muted); }
.import-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.input, .select {
  border: 1px solid var(--border-strong); border-radius: 6px; padding: 6px 9px;
  font-size: 13px; background: var(--surface); color: var(--text); min-width: 0;
}
.input-sm { width: 110px; }
.input-xs { width: 82px; }
.input-date { width: 140px; }
.input-file { font-size: 12.5px; max-width: 240px; }
.hint-text { font-size: 12px; color: var(--text-muted); margin: 6px 0 0; }
.import-sources-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.source-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 8px;
  padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;
}
.source-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
.source-badge {
  font-size: 11px; color: var(--primary); background: var(--primary-soft);
  padding: 2px 7px; border-radius: 999px; font-weight: 500;
}
.mini-details { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
.mini-details summary { cursor: pointer; user-select: none; color: var(--text-sub); }
.ft-tools-row { display: grid; grid-template-columns: 1.5fr 1fr; gap: 10px; margin-top: 10px; align-items: start; }
.ft-paste-box { display: flex; gap: 8px; align-items: flex-start; }
.ft-textarea { flex: 1; min-height: 44px; resize: vertical; font-family: inherit; font-size: 12px; }
.ft-live-box { display: flex; gap: 8px; align-items: center; }
.ft-live-box .input { flex: 1; }
.hint-inline { font-size: 12px; color: var(--text-muted); }

/* Period Switcher */
.period-bar { display: flex; flex-wrap: wrap; gap: 4px; }
.p-btn {
  border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-sub);
  border-radius: 6px; padding: 4px 8px; font-size: 12px; cursor: pointer; font-weight: 500;
}
.p-btn:hover { background: var(--surface-sub); }
.p-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
.custom-range-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  background: var(--surface-sub); border: 1px solid var(--border); border-radius: 7px;
  padding: 8px 12px; margin-bottom: 12px; font-size: 12.5px;
}
.main-controls-row {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 6px; margin-bottom: 10px;
}
.main-controls-row .period-bar { gap: 2px; flex-wrap: nowrap; }
.main-controls-row .p-btn { padding: 3px 5.5px; font-size: 11px; white-space: nowrap; }
.inline-date-range {
  display: inline-flex; flex-wrap: nowrap; align-items: center; gap: 4px;
  font-size: 11px; color: var(--text-muted); white-space: nowrap;
}
.inline-date-range .input-date { width: 108px; padding: 2px 5px; font-size: 11px !important; line-height: 1.25; -webkit-appearance: none; appearance: none; }
.inline-date-range .input-date::-webkit-date-and-time-value,
.inline-date-range .input-date::-webkit-datetime-edit { font-size: 11px !important; line-height: 1.25; text-align: center; }
.inline-date-range .btn-sm { padding: 3px 7px; font-size: 11px; }

/* Main Grids */
.grid-main-top { display: grid; grid-template-columns: 1.58fr 1fr; gap: 14px; align-items: stretch; }
.grid-main-top > .card { display: flex; flex-direction: column; }
.grid-main-top #chartScatter { flex: 1; display: flex; align-items: center; }
.rolling-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: stretch; }
.rolling-grid.rolling-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.rolling-grid .subcard { display: flex; flex-direction: column; min-width: 0; }
.rolling-grid .subcard > .subcard-head { flex: 0 0 auto; position: relative; justify-content: center; padding: 0 92px; min-height: 24px; }
.rolling-grid .subcard > .subcard-head h3 { text-align: center; }
.rolling-grid .subcard > .subcard-head > .dl-group { position: absolute; right: 0; top: 50%; transform: translateY(-50%); margin-left: 0; }
.rolling-grid.rolling-grid-3 .subcard > .subcard-head { position: static; justify-content: space-between; align-items: flex-start; padding: 0; gap: 6px; min-height: 28px; }
.rolling-grid.rolling-grid-3 .subcard > .subcard-head h3 { text-align: left; font-size: 12.2px; line-height: 1.25; }
.rolling-grid.rolling-grid-3 .subcard > .subcard-head > .dl-group { position: static; transform: none; flex-shrink: 0; }
@media (max-width: 1120px) {
  .rolling-grid.rolling-grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.rolling-grid .subcard > :not(.subcard-head) { display: flex; flex-direction: column; flex: 1; }
.rolling-grid .chart-wrap { flex: 1; display: flex; align-items: center; }
.rolling-grid .chart-footnote { margin-top: auto; padding-top: 6px; }
.monthly-hm-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: stretch; }
.monthly-hm-2col .subcard { display: flex; flex-direction: column; height: 100%; min-width: 0; }
.monthly-hm-2col .subcard > .subcard-head { flex: 0 0 auto; }
.monthly-hm-2col #monthlyHeatmapWrap,
.monthly-hm-2col #monthlyExcessHeatmapWrap {
  display: block;
  max-height: 360px;
  overflow-y: auto;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  flex: 1 1 auto;
}
.monthly-hm-2col .heatmap-table { width: 100%; height: auto; }
.monthly-hm-2col .heatmap-table thead th {
  position: sticky; top: 0; z-index: 2; background: var(--surface-sub);
}
.monthly-2col { display: grid; grid-template-columns: 1.6fr 1fr; gap: 12px; align-items: stretch; margin-top: 12px; }
.monthly-2col .subcard { display: flex; flex-direction: column; height: 100%; min-width: 0; }
.monthly-2col .subcard > .subcard-head { flex: 0 0 auto; }
.monthly-2col .subcard > :not(.subcard-head) {
  height: 324px; min-height: 324px; max-height: 324px;
  overflow-y: auto; display: flex; flex-direction: column;
  justify-content: flex-start; align-items: stretch;
}
.monthly-2col #monthlyBestWorst,
.monthly-2col #monthlyExcessBestWorst {
  display: block;
  overflow-x: hidden;
}
.subcard-bench-tag {
  font-size: 11px; font-weight: 500; color: var(--text-muted);
  margin-left: 6px; white-space: nowrap;
}
.hm-head-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.period-bar-xs .p-btn { padding: 2px 6px; font-size: 10.5px; line-height: 1.3; }
.btn-chip.is-selected { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); font-weight: 600; }
.btn-chip-imported { border-color: var(--primary); color: var(--primary); background: var(--primary-soft); }
.monthly-2col #chartMonthlyHist,
.monthly-2col #chartMonthlyExcessHist {
  overflow: hidden; align-items: center; justify-content: center;
}
.monthly-2col #chartMonthlyHist .chart-wrap,
.monthly-2col #chartMonthlyExcessHist .chart-wrap {
  width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
}
.monthly-2col #chartMonthlyHist .svg-chart,
.monthly-2col #chartMonthlyExcessHist .svg-chart {
  width: 100%; height: 100%; max-height: 320px; object-fit: contain;
}
.monthly-2col .bw-table thead th {
  position: sticky; top: 0; z-index: 2; background: var(--surface-sub);
}
.bw-table { width: 100%; height: 100%; table-layout: fixed; font-size: clamp(10px, 0.85vw, 12px); line-height: 1.35; }
.data-table.bw-table th, .data-table.bw-table td { white-space: nowrap; text-align: center; padding: 5px 2px; font-size: inherit; overflow: hidden; text-overflow: ellipsis; }
.data-table.bw-table th { font-size: 0.88em; }
.bw-table th:nth-child(1), .bw-table td:nth-child(1) { width: 8%; }
.bw-table th:nth-child(2), .bw-table td:nth-child(2) { width: 23.5%; }
.bw-table th:nth-child(3), .bw-table td:nth-child(3) { width: 22.5%; }
.bw-table th:nth-child(4), .bw-table td:nth-child(4) { width: 23.5%; }
.bw-table th:nth-child(5), .bw-table td:nth-child(5) { width: 22.5%; }

/* Drawdown Analysis (1 Chart + 1 Top-5 Table, Equal Height Full Row) */
.drawdown-2col { display: grid; grid-template-columns: 1.32fr 1fr; gap: 12px; align-items: stretch; }
.drawdown-2col .subcard { display: flex; flex-direction: column; height: 100%; min-width: 0; }
.drawdown-2col .subcard > .subcard-head { flex: 0 0 auto; }
.drawdown-2col .subcard > :not(.subcard-head) {
  height: 296px; min-height: 296px; max-height: 296px;
  display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch;
  overflow: hidden;
}
.drawdown-2col #chartDrawdown { align-items: center; justify-content: center; }
.drawdown-2col #chartDrawdown .chart-wrap { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.drawdown-2col #chartDrawdown .svg-chart { width: 100%; height: 100%; max-height: 292px; object-fit: contain; }
.drawdown-2col #drawdownTop5Wrap { display: block; overflow-x: hidden; overflow-y: auto; }
.dd-table { width: 100%; height: 100%; table-layout: fixed; font-size: clamp(10.5px, 0.85vw, 12px); line-height: 1.35; }
.data-table.dd-table th, .data-table.dd-table td { white-space: nowrap; text-align: center; padding: 6px 2px; font-size: inherit; overflow: hidden; text-overflow: ellipsis; }
.data-table.dd-table th { white-space: normal; line-height: 1.22; vertical-align: middle; padding: 5px 2px; font-size: 0.92em; overflow: visible; text-overflow: clip; }
.dd-table th:nth-child(1), .dd-table td:nth-child(1) { width: 6%; }
.dd-table th:nth-child(2), .dd-table td:nth-child(2) { width: 14%; }
.dd-table th:nth-child(3), .dd-table td:nth-child(3) { width: 18%; }
.dd-table th:nth-child(4), .dd-table td:nth-child(4) { width: 18%; }
.dd-table th:nth-child(5), .dd-table td:nth-child(5) { width: 19%; }
.dd-table th:nth-child(6), .dd-table td:nth-child(6) { width: 12.5%; }
.dd-table th:nth-child(7), .dd-table td:nth-child(7) { width: 12.5%; }
.dd-unrec { color: #b45309; font-weight: 500; }

.fixed-table tr.ref-summary-row td { background: var(--surface-sub); border-top: 1.5px solid var(--border-strong); color: var(--text-sub); }
.fixed-table tr.ref-summary-row + tr.ref-summary-row td { border-top: 1px solid var(--border); }
/* Fund Scorecard & Rating */
.sc-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.btn-dl.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.sc-weights-panel {
  display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px;
  padding: 10px 12px; margin-bottom: 10px;
  background: var(--surface-sub); border: 1px solid var(--border); border-radius: 8px;
}
.sc-weight-item { display: flex; flex-direction: column; gap: 4px; min-width: 110px; flex: 1 1 110px; font-size: 11.5px; color: var(--text-sub); }
.sc-weight-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.sc-weight-head b { color: var(--text); font-variant-numeric: tabular-nums; }
.sc-weight-input-wrap {
  display: flex; align-items: center; gap: 4px;
  background: var(--surface); border: 1px solid var(--border-strong); border-radius: 6px;
  padding: 3px 7px; transition: border-color 0.15s;
}
.sc-weight-input-wrap:focus-within { border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary-soft); }
.sc-weight-input {
  width: 100%; min-width: 0; border: none; outline: none; background: transparent;
  font-size: 12.5px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums;
}
.sc-weight-pct { font-size: 11.5px; color: var(--text-muted); font-weight: 600; user-select: none; }
.sc-weights-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; align-self: flex-end; }
.sc-weight-total { font-size: 11.5px; color: var(--text-sub); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sc-weight-total.is-warn b { color: #b45309; }
.sc-weight-total.is-ok b { color: #15803d; }
.scorecard-table { width: 100%; table-layout: fixed; font-size: clamp(11px, 0.9vw, 12.5px); }
.data-table.scorecard-table th, .data-table.scorecard-table td { text-align: center; padding: 7px 5px; vertical-align: middle; font-size: inherit; }
.data-table.scorecard-table th { white-space: normal; line-height: 1.22; font-size: 0.9em; }
.data-table.scorecard-table .sc-col-fund { text-align: left; vertical-align: middle; white-space: normal; overflow: hidden; }
.scorecard-table th:nth-child(1), .scorecard-table td:nth-child(1) { width: 5.2%; }
.scorecard-table th:nth-child(2), .scorecard-table td:nth-child(2) { width: 21.0%; }
.scorecard-table th:nth-child(3), .scorecard-table td:nth-child(3) { width: 11.8%; }
.scorecard-table th:nth-child(4), .scorecard-table td:nth-child(4) { width: 8.2%; }
.scorecard-table th:nth-child(5), .scorecard-table td:nth-child(5) { width: 8.7%; }
.scorecard-table th:nth-child(6), .scorecard-table td:nth-child(6) { width: 8.7%; }
.scorecard-table th:nth-child(7), .scorecard-table td:nth-child(7) { width: 8.7%; }
.scorecard-table th:nth-child(8), .scorecard-table td:nth-child(8) { width: 8.7%; }
.scorecard-table th:nth-child(9), .scorecard-table td:nth-child(9) { width: 8.7%; }
.scorecard-table th:nth-child(10), .scorecard-table td:nth-child(10) { width: 10.3%; }
.sc-rank { font-weight: 700; color: var(--text-sub); font-variant-numeric: tabular-nums; }
.sc-fund-line1 { display: flex; align-items: center; gap: 5px; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-fund-line1 .dot { margin-right: 0; flex-shrink: 0; }
.sc-fund-line2 { margin-top: 2px; padding-left: 13px; font-size: 11px; color: var(--text-muted); font-weight: 400; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-fund-sub { margin-left: 6px; font-size: 11px; color: var(--text-muted); font-weight: 400; }
.sc-stars { display: inline-flex; align-items: center; justify-content: center; gap: 1px; vertical-align: middle; }
.sc-star-num { margin-left: 4px; font-size: 11px; font-weight: 600; color: var(--text-sub); font-variant-numeric: tabular-nums; }
.sc-overall-pill {
  display: inline-block; min-width: 44px; padding: 2px 8px; border-radius: 99px;
  font-weight: 700; font-size: 12px; font-variant-numeric: tabular-nums;
}
.sc-tier-high { background: rgba(21,128,61,0.12); color: #15803d; }
.sc-tier-good { background: rgba(37,99,235,0.11); color: #1d4ed8; }
.sc-tier-mid { background: rgba(217,119,6,0.12); color: #b45309; }
.sc-tier-low { background: rgba(220,38,38,0.11); color: #b91c1c; }
.sc-tier-na { background: var(--surface-sub); color: var(--text-muted); }
.sc-pillar-cell { cursor: help; }
.sc-pillar-val { font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; margin-bottom: 3px; }
.sc-bar-track { width: 78%; max-width: 64px; height: 4px; background: var(--border); border-radius: 99px; margin: 0 auto; overflow: hidden; }
.sc-bar-fill { height: 100%; border-radius: 99px; }
.sc-profile-pill {
  display: inline-block; padding: 2px 7px; border-radius: 6px;
  background: var(--surface-sub); border: 1px solid var(--border);
  font-size: 10.5px; font-weight: 600; color: var(--text-sub); white-space: nowrap;
}
.sc-note { margin-top: 7px; font-size: 11px; color: var(--text-muted); }

/* Charts */
.chart-wrap { position: relative; width: 100%; }
.svg-chart { width: 100%; height: auto; display: block; }
.svg-chart-fixed { display: block; }
.chart-scroll-x { width: 100%; overflow-x: auto; }
.axis-text { font-size: 11px; fill: #000000; font-variant-numeric: tabular-nums; }
.axis-text.rolling-axis { font-size: 10.5px; }
.axis-title { font-size: 11.5px; fill: #000000; font-weight: 500; }
.axis-partial { fill: #000000; font-weight: 600; }
.axis-sub { font-size: 9.5px; fill: #b45309; }
.end-label { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
.scatter-label { font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.bar-val-label { font-size: 9.5px; fill: #000000; font-variant-numeric: tabular-nums; }
.chart-empty {
  padding: 28px 14px; text-align: center; color: var(--text-muted);
  background: var(--surface-sub); border: 1px dashed var(--border-strong); border-radius: 8px; font-size: 13px;
}
.chart-tooltip {
  position: absolute; z-index: 20; pointer-events: none;
  background: rgba(15, 23, 42, 0.94); color: #f8fafc; padding: 8px 10px;
  border-radius: 7px; font-size: 12px; min-width: 175px; box-shadow: 0 4px 12px rgba(0,0,0,0.2);
}
.tt-date { font-weight: 600; margin-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.16); padding-bottom: 3px; }
.tt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 1px 0; font-variant-numeric: tabular-nums; }
.tt-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.legend-inline { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; color: #000000; }
.legend-inline i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }
.roll-pos-table-wrap {
  width: 100%;
  overflow-x: hidden;
  text-align: center;
  margin: 2px 0 10px 0;
}
.roll-pos-table {
  width: 100%;
  table-layout: fixed;
  margin: 0 auto;
  border-collapse: collapse;
  font-size: 10.5px;
  line-height: 1.28;
  font-variant-numeric: tabular-nums;
  background: var(--surface, #fff);
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 6px;
  overflow: hidden;
}
.roll-pos-table th,
.roll-pos-table td {
  padding: 4px 6px;
  text-align: center;
  vertical-align: middle;
  border: 1px solid var(--border, #e2e8f0);
  white-space: nowrap;
}
.roll-pos-table thead th {
  background: var(--surface-2, #f8fafc);
  font-weight: 600;
  color: var(--text, #0f172a);
}
.roll-pos-table .roll-pos-corner,
.roll-pos-table .roll-pos-rowlbl {
  text-align: left;
  font-weight: 600;
  color: var(--text-sub, #475569);
  background: var(--surface-2, #f8fafc);
}
.roll-pos-table .roll-th-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.roll-pos-table .roll-th-dot {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 11px;
  margin-bottom: 2px;
}
.roll-pos-table .roll-th-name {
  line-height: 1.2;
}
.roll-pos-table .roll-bm-sub {
  font-size: 1em;
  font-weight: 600;
  color: var(--text, #0f172a);
  line-height: 1.2;
  margin-top: 1px;
}
.stress-scroll-wrap {
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  padding-bottom: 4px;
}
.stress-legend-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 8px 16px;
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--text, #0f172a);
}
.stress-leg-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.stress-leg-item i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  flex-shrink: 0;
}
.stress-scroll-hint {
  text-align: center;
  font-size: 11px;
  color: var(--text-muted, #64748b);
  margin-top: 5px;
}
.rolling-stats {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 6px 8px;
  margin-top: 8px;
  margin-bottom: 2px;
}
.roll-pill {
  display: flex; align-items: center; justify-content: center; gap: 4px; width: 100%;
  font-size: 11px; background: var(--surface); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; color: var(--text-sub);
  font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.roll-pill i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.chart-footnote { font-size: 11px; color: var(--text-muted); margin-top: 4px; }

/* Tables */
.table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
.data-table {
  width: 100%; border-collapse: collapse; font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}
.data-table th, .data-table td {
  border-bottom: 1px solid var(--border); padding: 7px 9px; text-align: left;
}
.data-table thead th {
  background: var(--surface-sub); color: var(--text-sub); font-weight: 600;
  border-bottom: 2px solid var(--border-strong); white-space: nowrap;
}
.fixed-table th, .fixed-table td.num-cell { text-align: center; }
.th-sub { display: block; font-size: 10.5px; font-weight: 400; color: var(--text-muted); }
.col-sticky-left {
  position: sticky; left: 0; z-index: 2; background: var(--surface);
  border-right: 1px solid var(--border);
}
.data-table thead .col-sticky-left { background: var(--surface-sub); z-index: 3; }
.info-table-transposed th, .info-table-transposed td { padding: 7px 6px; font-size: 11.5px; line-height: 1.35; }
.info-table-transposed thead th { white-space: normal; vertical-align: bottom; line-height: 1.25; }
.info-table-transposed td:nth-child(1) { white-space: nowrap; }
.info-table-transposed td:nth-child(2) { min-width: 145px; max-width: 210px; }
.info-table-transposed td:nth-child(3), .info-table-transposed td:nth-child(4), .info-table-transposed td:nth-child(5) { white-space: nowrap; }
.info-table-transposed td:nth-child(12), .info-table-transposed td:nth-child(13) { white-space: nowrap; }
.m-row-flex { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.freq-tag { font-size: 10px; font-weight: 500; padding: 1px 6px; border-radius: 999px; white-space: nowrap; letter-spacing: 0.01em; border: 1px solid var(--border); color: var(--text-muted); background: var(--surface-sub); }
.freq-tag.freq-monthly { color: #2563eb; background: #eff6ff; border-color: #dbeafe; }
.freq-tag.freq-daily { color: #475569; background: #f8fafc; border-color: #e2e8f0; }
.freq-tag.freq-annual { color: #7c3aed; background: #f5f3ff; border-color: #ede9fe; }
.dl-group { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
.card-head > .dl-group, .subcard-head > .dl-group { margin-left: auto; align-self: flex-start; }
.btn-dl { appearance: none; border: 1px solid var(--border); background: var(--surface-sub); color: var(--text-muted); font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 6px; cursor: pointer; line-height: 1.5; transition: all 0.15s ease; }
.btn-dl:hover { color: var(--primary); border-color: var(--primary); background: var(--surface); }
.btn-zoom { display: inline-flex; align-items: center; justify-content: center; padding: 3px 6px; line-height: 1; }
.btn-zoom svg { display: block; width: 13px; height: 13px; }
.chart-zoom-overlay {
  position: fixed; inset: 0; z-index: 9999;
  background: rgba(15, 23, 42, 0.62);
  backdrop-filter: blur(2px);
  display: flex; align-items: center; justify-content: center;
  padding: 18px;
}
.chart-zoom-dialog {
  width: min(94vw, 1480px); height: min(88vh, 900px);
  background: var(--surface); border: 1px solid var(--border-strong);
  border-radius: 12px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35);
  display: flex; flex-direction: column; overflow: hidden;
}
.chart-zoom-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 11px 16px; border-bottom: 1px solid var(--border);
  background: var(--surface-sub); flex: 0 0 auto;
}
.chart-zoom-title { font-size: 14.5px; font-weight: 700; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chart-zoom-tools { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
.chart-zoom-pct {
  min-width: 48px; text-align: center; font-size: 11.5px; font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.chart-zoom-stage {
  flex: 1 1 auto; overflow: auto; padding: 18px 22px;
  display: flex; align-items: center; justify-content: center;
  background: var(--surface);
}
.chart-zoom-stage.is-zoomed-in { align-items: flex-start; justify-content: flex-start; }
.chart-zoom-inner {
  width: 100%; height: 100%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  transition: width 0.14s ease;
}
.chart-zoom-stage.is-zoomed-in .chart-zoom-inner { height: auto; }
.chart-zoom-inner .chart-wrap { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.chart-zoom-stage.is-zoomed-in .chart-zoom-inner .chart-wrap { height: auto; }
.chart-zoom-inner .svg-chart { width: 100%; height: auto; max-height: 100%; max-width: 100%; object-fit: contain; }
.chart-zoom-stage.is-zoomed-in .chart-zoom-inner .svg-chart { max-height: none; max-width: none; }
.chart-zoom-stage.is-table-mode { align-items: flex-start; justify-content: flex-start; padding: 14px 18px; }
.chart-zoom-inner.is-table-zoom {
  width: 100%; height: auto; align-items: stretch; justify-content: flex-start;
  transition: none;
}
.chart-zoom-inner.is-table-zoom table { width: 100%; height: auto; }
.chart-zoom-inner.is-table-zoom thead th { position: sticky; top: 0; z-index: 3; }
.subcard-head { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; width: 100%; }
.subcard-head h3 { margin: 0 !important; min-width: 0; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
.num-cell { font-variant-numeric: tabular-nums; white-space: nowrap; }
.center-cell { text-align: center !important; }
.val-pos { color: var(--pos); font-weight: 500; }
.val-neg { color: var(--neg); font-weight: 500; }
.val-muted { color: var(--text-muted); }
.clickable { cursor: pointer; }
.clickable:hover { background: var(--primary-soft); }
.mini-table th, .mini-table td { padding: 5px 7px; font-size: 12px; }

/* Monthly Heatmap */
#monthlyHeatmapWrap, #monthlyExcessHeatmapWrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.heatmap-table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: clamp(8.5px, 0.72vw, 11px); font-variant-numeric: tabular-nums; }
.heatmap-table th, .heatmap-table td {
  border: 1px solid var(--border); padding: 5.5px 1px; text-align: center; white-space: nowrap; overflow: hidden; line-height: 1.35;
}
.heatmap-table th { background: var(--surface); color: var(--text-sub); font-weight: 600; }
.hm-year { font-weight: 600; background: var(--surface); color: var(--text); }
.hm-annual-th { border-left: 2px solid var(--border-strong) !important; }
.hm-annual { font-weight: 600; background: var(--surface-sub); border-left: 2px solid var(--border-strong) !important; white-space: nowrap; }
.hm-empty { background: var(--surface-sub); }
.hm-partial {
  background: repeating-linear-gradient(45deg, #f1f5f9, #f1f5f9 4px, #e2e8f0 4px, #e2e8f0 8px);
  color: var(--text-sub); position: relative;
}
.hm-tag {
  font-size: 9px; background: #475569; color: #fff; border-radius: 2px;
  padding: 0 2px; margin-left: 2px; vertical-align: top;
}

/* Risk Matrix */
.risk-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.risk-actions { display: flex; gap: 6px; }
.risk-table-scroll {
  width: 100%; overflow-x: hidden; border: 1px solid var(--border); border-radius: 8px;
}
.risk-table { width: 100%; table-layout: auto; border-collapse: collapse; font-size: clamp(9.5px, 0.82vw, 12.5px); }
.risk-table th, .risk-table td { padding: 6px 5px; }
.risk-table thead th.col-fund { text-align: center; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.risk-table .col-metric { min-width: 0; width: 28%; }
.layout-single .risk-table { width: 100%; }
.layout-single .risk-table .col-metric { min-width: 0; width: 32%; }
.layout-single .risk-table thead th.col-fund { min-width: 0; }
.risk-table .m-single { font-size: inherit; white-space: normal; line-height: 1.25; }
.risk-table .freq-tag { font-size: max(8.5px, 0.8em); padding: 1px 4px; }
.m-zh { font-weight: 600; color: var(--text); font-size: 12.5px; line-height: 1.3; }
.m-en { font-size: 11px; color: var(--text-muted); line-height: 1.25; }
.m-single { font-weight: 500; color: var(--text); font-size: 12.5px; white-space: nowrap; }
.group-row td {
  background: #edf2f7 !important; color: #1e293b; font-weight: 700;
  font-size: 12.5px; padding: 7px 10px; border-top: 1px solid var(--border-strong);
}
.narrow-fund-picker {
  margin-bottom: 10px; padding: 8px 10px; background: var(--surface-sub);
  border: 1px solid var(--border); border-radius: 7px; font-size: 12.5px;
}
.narrow-fund-picker select { margin-top: 4px; width: 100%; }

/* Info Cards (Narrow Screen) */
.info-cards { display: grid; grid-template-columns: 1fr; gap: 12px; }
.info-card {
  background: var(--surface-sub); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px;
}
.info-card-title { font-size: 13.5px; margin-bottom: 8px; }
.info-dl { margin: 0; }
.info-dl-row {
  display: flex; justify-content: space-between; gap: 10px; padding: 5px 4px;
  border-bottom: 1px solid var(--border); font-size: 12.5px;
}
.info-dl-row dt { color: var(--text-muted); flex-shrink: 0; }
.info-dl-row dd { margin: 0; text-align: right; word-break: break-word; }

/* Footer */
.footer-card details summary { cursor: pointer; font-weight: 600; color: var(--text-sub); font-size: 13.5px; }
.footer-body { margin-top: 12px; font-size: 12.5px; color: var(--text-sub); }
.footer-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 12px; }
.footer-body ul { margin: 6px 0 0; padding-left: 18px; }
.footer-body li { margin-bottom: 4px; }
.disclaimer {
  margin: 10px 0 0; padding-top: 10px; border-top: 1px solid var(--border);
  font-size: 12px; color: var(--text-muted);
}

/* Modal */
.modal-backdrop {
  position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45);
  z-index: 100; display: flex; align-items: center; justify-content: center; padding: 16px;
}
.modal-box {
  background: var(--surface); border-radius: 10px; max-width: 600px; width: 100%;
  max-height: 85vh; overflow: auto; box-shadow: 0 12px 32px rgba(0,0,0,0.22);
  border: 1px solid var(--border);
}
.modal-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 16px; border-bottom: 1px solid var(--border);
}
.modal-head h3 { font-size: 15px; }
.btn-close {
  background: none; border: none; font-size: 22px; color: var(--text-muted); cursor: pointer; line-height: 1;
}
.modal-body { padding: 14px 16px; }
.modal-kv { width: 100%; border-collapse: collapse; font-size: 13px; }
.modal-kv th, .modal-kv td {
  padding: 7px 8px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top;
}
.modal-kv th { width: 140px; color: var(--text-muted); font-weight: 500; white-space: nowrap; }
.modal-kv code {
  background: var(--surface-sub); padding: 2px 5px; border-radius: 4px; font-size: 12px; word-break: break-all;
}

.inline-select { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-sub); }

/* 严格 900 / 901 CSS px 窄屏分界 */
@media (max-width: 900px) {
  #app { padding: 10px 10px 28px; }
  .desktop-only { display: none !important; }
  .grid-main-top { grid-template-columns: 1fr; }
  .rolling-grid, .rolling-grid.rolling-grid-3 { grid-template-columns: 1fr; }
  .rolling-layout-bar { display: none; }
  .monthly-hm-2col, .monthly-2col { grid-template-columns: 1fr; }
  .monthly-hm-2col #monthlyHeatmapWrap,
  .monthly-hm-2col #monthlyExcessHeatmapWrap { max-height: none; overflow-x: auto !important; -webkit-overflow-scrolling: touch; }
  .monthly-hm-2col .heatmap-table { min-width: 620px; font-size: 11px; }
  .drawdown-2col { grid-template-columns: 1fr; }
  .drawdown-2col .subcard > :not(.subcard-head) { height: auto; min-height: 0; max-height: none; overflow: visible; }
  .drawdown-2col #chartDrawdown .svg-chart { height: auto; max-height: none; }
  .monthly-2col .subcard > :not(.subcard-head) { height: auto; min-height: 0; max-height: none; overflow-y: visible; }
  .monthly-2col #chartMonthlyHist .svg-chart,
  .monthly-2col #chartMonthlyExcessHist .svg-chart { height: auto; max-height: none; }
  .settings-grid { grid-template-columns: 1fr; }
  .import-sources-grid { grid-template-columns: 1fr; }
  .ft-tools-row { grid-template-columns: 1fr; }
  .form-grid-2 { grid-template-columns: 1fr; }
  .footer-grid { grid-template-columns: 1fr; }
  .risk-table .col-metric { min-width: 170px; max-width: 210px; }
  .risk-table thead th.col-fund { min-width: 100px; }
  .topbar { padding: 10px 12px; }
  .card { padding: 12px; }
  .period-bar { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; scrollbar-width: none; }
  .period-bar::-webkit-scrollbar { display: none; }
  .p-btn { flex: 0 0 auto; min-height: 34px; }
}
@media (max-width: 640px) {
  #app { padding: 8px 8px max(28px, env(safe-area-inset-bottom)); }
  .topbar { gap: 8px; }
  .topbar-pills { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; scrollbar-width: none; }
  .topbar-pills::-webkit-scrollbar { display: none; }
  .topbar-pills .pill { flex: 0 0 auto; }
  .topbar-actions { width: 100%; display: flex; flex-wrap: wrap; gap: 6px; }
  .topbar-actions .btn { flex: 1 1 auto; text-align: center; min-height: 38px; }
  .import-bar-3 { grid-template-columns: 1fr !important; }
  .date-range-inline { width: 100%; flex-wrap: wrap; gap: 6px; }
  .date-range-inline input[type="date"] { flex: 1 1 120px; }
  input, select, textarea { font-size: 13px !important; }
  .inline-date-range .input-date { font-size: 11px !important; width: auto !important; min-width: 96px; padding: 3px 6px; min-height: 28px; }
  .btn { min-height: 38px; }
  .risk-table .col-metric { min-width: 165px; max-width: 205px; }
  .m-row-flex { flex-direction: column; align-items: flex-start; gap: 2px; }
  .modal-card { width: 94vw !important; max-width: 94vw !important; max-height: 84vh; overflow-y: auto; }
  .info-card { padding: 10px; }
}

/* Stress Scenarios Performance */
.stress-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.stress-cat-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.stress-name-cell { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.stress-ev-name { font-weight: 400; color: var(--text); }
.stress-cat-pill { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 99px; white-space: nowrap; letter-spacing: 0.02em; }
.stress-cat-pill.cat-equity { background: rgba(37,99,235,0.10); color: #1d4ed8; }
.stress-cat-pill.cat-rates { background: rgba(217,119,6,0.12); color: #b45309; }
.stress-cat-pill.cat-credit { background: rgba(147,51,234,0.10); color: #7e22ce; }
.stress-cat-pill.cat-macro { background: rgba(13,148,136,0.12); color: #0f766e; }
.data-table.stress-table th.num-cell, .data-table.stress-table td.num-cell { text-align: center; }
.stress-table td.stress-pos { background: rgba(22,163,74,0.08); color: #15803d; }
.stress-table td.stress-pos-strong { background: rgba(22,163,74,0.16); color: #166534; font-weight: 600; }
.stress-table td.stress-neg { background: rgba(220,38,38,0.05); color: #b91c1c; }
.stress-table td.stress-neg-mid { background: rgba(220,38,38,0.11); color: #991b1b; }
.stress-table td.stress-neg-deep { background: rgba(220,38,38,0.19); color: #7f1d1d; font-weight: 600; }
.stress-summary-row td { background: var(--surface-alt, #f8fafc); border-top: 1.5px solid var(--border); }
.mono-sm { font-size: 11.5px; font-variant-numeric: tabular-nums; }

/* Enhanced Mobile Responsiveness (<= 900px tablet / <= 640px phone) — Desktop untouched */
html, body { max-width: 100%; overflow-x: hidden; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
input, select, textarea, button { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.card, .subcard, .table-wrap, .chart-wrap { min-width: 0; max-width: 100%; }
.table-wrap { -webkit-overflow-scrolling: touch; }

@media (max-width: 900px) {
  .scorecard-table { table-layout: auto; min-width: 740px; font-size: 12px; }
  .scorecard-table th:nth-child(2), .scorecard-table td:nth-child(2) { min-width: 155px; width: auto; }
  .fixed-table { min-width: 660px; }
  .dd-table { min-width: 500px; }
  .heatmap-table { min-width: 600px; }
  .stress-table { min-width: 640px; }
  .drawdown-2col #drawdownTop5Wrap,
  .monthly-2col #monthlyBestWorst,
  .monthly-2col #monthlyExcessBestWorst { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .rolling-grid .subcard > .subcard-head {
    position: static; justify-content: space-between; flex-wrap: wrap;
    padding: 0; gap: 6px; min-height: 0;
  }
  .rolling-grid .subcard > .subcard-head h3 { text-align: left; }
  .rolling-grid .subcard > .subcard-head > .dl-group {
    position: static; transform: none; margin-left: auto;
  }
  .sc-weights-panel { grid-template-columns: repeat(2, 1fr); gap: 8px; }
  .sc-weights-actions { grid-column: 1 / -1; justify-content: space-between; }
}

@media (max-width: 640px) {
  .topbar h1 { font-size: 18px; line-height: 1.25; }
  .card { padding: 11px 10px; border-radius: 10px; }
  .subcard { padding: 10px 9px; }
  .card-head { flex-direction: column; align-items: stretch; gap: 8px; }
  .card-head > div:first-child { width: 100%; }
  .card-head h2 { font-size: 15.5px; }
  .subcard-head { flex-wrap: wrap; gap: 6px; }
  .subcard-head h3 { font-size: 13px; }
  .sc-controls, .stress-controls { width: 100%; justify-content: flex-start; gap: 6px; }
  .card-head > .dl-group { align-self: flex-end; }
  .inline-select { width: 100%; justify-content: space-between; }
  .inline-select .select { flex: 1; min-width: 0; max-width: 100%; }
  .stress-cat-bar {
    flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch;
    max-width: 100%; scrollbar-width: none; padding-bottom: 2px;
  }
  .stress-cat-bar::-webkit-scrollbar { display: none; }
  .stress-cat-bar .p-btn { flex: 0 0 auto; }

  /* Keep table scrolling smooth on narrow phones without sticky column eating half the viewport */
  .stress-table .col-sticky-left { position: static !important; min-width: 165px !important; }
  .fixed-table .col-sticky-left,
  .info-table-transposed .col-sticky-left { max-width: 130px; overflow: hidden; text-overflow: ellipsis; }
  .bw-table { min-width: 340px; font-size: 11px; }

  /* Prevent wide SVG charts from shrinking text to unreadable sizes on phones: enable smooth horizontal swipe */
  #chartCumulative .chart-wrap,
  #chartAnnual .chart-wrap,
  #chartDrawdown .chart-wrap,
  #chartStress .chart-wrap,
  #chartRollRet .chart-wrap,
  #chartRollVol .chart-wrap,
  #chartRollSharpe .chart-wrap,
  #chartRollActiveRet .chart-wrap,
  #chartRollTe .chart-wrap,
  #chartRollIr .chart-wrap,
  #chartRollBeta .chart-wrap,
  #chartRollAlpha .chart-wrap,
  #chartRollCorr .chart-wrap,
  #chartMonthlyHist .chart-wrap,
  #chartMonthlyExcessHist .chart-wrap {
    overflow-x: auto; -webkit-overflow-scrolling: touch;
    justify-content: flex-start !important; align-items: flex-start;
  }
  #chartCumulative .svg-chart { min-width: 540px; height: auto; }
  #chartAnnual .svg-chart { min-width: 560px; height: auto !important; }
  #chartDrawdown .svg-chart { min-width: 500px; height: auto; }
  #chartStress .svg-chart { min-width: 760px; height: auto; }
  #chartRollRet .svg-chart,
  #chartRollVol .svg-chart,
  #chartRollSharpe .svg-chart,
  #chartRollActiveRet .svg-chart,
  #chartRollTe .svg-chart,
  #chartRollIr .svg-chart,
  #chartRollBeta .svg-chart,
  #chartRollAlpha .svg-chart,
  #chartRollCorr .svg-chart { min-width: 480px; height: auto; }
  #chartMonthlyHist .svg-chart,
  #chartMonthlyExcessHist .svg-chart { min-width: 460px; height: auto; }

  /* Lightbox Zoom Modal & Detail Modal mobile polish */
  .zoom-box { width: 98vw; height: 92vh; border-radius: 8px; }
  .zoom-head { flex-wrap: wrap; gap: 6px; padding: 10px 12px; }
  .zoom-controls { width: 100%; justify-content: flex-end; }
  .modal-backdrop { padding: 8px; }
  .modal-box { max-height: 90vh; }
  .modal-kv th { width: 105px; font-size: 12px; }
  .modal-kv td { font-size: 12px; }
  .info-dl { grid-template-columns: 1fr; }
}

/* Mobile Polish Pass v2 (<= 900px tablet / <= 640px phone) — Desktop (>900px) untouched */
button, .btn, .p-btn, .tab-btn, .fund-chip { touch-action: manipulation; }
@media (max-width: 900px) {
  .stress-legend-bar { flex-wrap: wrap; gap: 8px 14px; padding: 8px 6px 2px; font-size: 11.5px; color: #000000; }
  .roll-pos-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; }
  .card-head { gap: 8px; }
}
@media (max-width: 640px) {
  #app { padding: 8px 8px max(32px, env(safe-area-inset-bottom)); }
  .dl-group { display: inline-flex; flex-wrap: nowrap; gap: 4px; align-items: center; }
  .dl-group .btn, .btn-sm {
    min-height: 30px !important;
    padding: 4px 8px !important;
    font-size: 11px !important;
    line-height: 1.2;
  }
  .topbar-title-row, .topbar-sub { flex-wrap: wrap; gap: 4px 8px; }
  .fund-chips-wrap, .chip-group { gap: 6px; }
  .fund-chip { font-size: 12px; padding: 5px 9px; min-height: 32px; }
  .badge, .pill, .period-note, .chart-note {
    max-width: 100%;
    white-space: normal;
    word-break: break-word;
    line-height: 1.4;
  }
  .roll-pos-table { font-size: 10.5px; }
  .roll-pos-table th, .roll-pos-table td { padding: 4px 3px; }
  .stress-scroll-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; }
  #chartStress .svg-chart { min-width: 0; }
  .stress-legend-bar {
    flex-wrap: wrap; justify-content: center;
    gap: 6px 12px; font-size: 11px; color: #000000;
  }
  #chartScatter .svg-chart { width: 100%; min-width: 0; height: auto; }
  #chartMonthlyHist .svg-chart,
  #chartMonthlyExcessHist .svg-chart { min-width: 440px; height: auto; }
  .table-wrap {
    position: relative;
    border-radius: 8px;
    background:
      linear-gradient(to right, #ffffff 25%, rgba(255,255,255,0)) left center / 24px 100%,
      linear-gradient(to left, #ffffff 25%, rgba(255,255,255,0)) right center / 24px 100%,
      radial-gradient(farthest-side at 0 50%, rgba(15,23,42,0.12), rgba(15,23,42,0)) left center / 10px 100%,
      radial-gradient(farthest-side at 100% 50%, rgba(15,23,42,0.12), rgba(15,23,42,0)) right center / 10px 100%;
    background-repeat: no-repeat;
    background-attachment: local, local, scroll, scroll;
  }
  .fixed-table .col-sticky-left,
  .info-table-transposed .col-sticky-left { max-width: 118px; font-size: 11.5px; }
  .zoom-box { width: 98vw; height: 90dvh; border-radius: 8px; }
  .modal-box { max-height: 88dvh; }
}



.info-table-transposed thead th, .info-table-transposed tbody td { text-align: left !important; vertical-align: middle !important; }
.info-table-transposed th.ff-col-accInc { white-space: nowrap; min-width: 74px; }
.info-table-transposed th.ff-col-fundInceptionDate { white-space: nowrap; min-width: 108px; }
.info-table-transposed th.ff-col-shareInceptionDate { min-width: 108px; }

.mgr-grid {
  display: grid;
  grid-template-columns: max-content max-content;
  column-gap: 10px;
  row-gap: 2px;
  align-items: baseline;
  text-align: left;
}
.mgr-name { white-space: nowrap; text-align: left; }
.mgr-date { white-space: nowrap; text-align: left; font-variant-numeric: tabular-nums; }
@media (max-width: 640px) {
  .mgr-grid { column-gap: 8px; font-size: 12px; }
  .mgr-name { white-space: normal; }
}

/* Mobile Settings & Import Overflow Fix v3 — Prevents Grid/Select Right-Edge Clipping on iPhone/Android */
.settings-grid, .settings-block, .form-grid-2, .field, .form-row, .mini-details, .fund-chips, .quick-row {
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}
.settings-block .input, .settings-block .select {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  text-overflow: ellipsis;
}
.mini-details summary {
  white-space: normal;
  word-break: break-word;
  line-height: 1.45;
}
@media (max-width: 640px) {
  .settings-grid { grid-template-columns: minmax(0, 1fr) !important; gap: 12px; }
  .settings-block { width: 100%; min-width: 0 !important; overflow: hidden; }
  .form-grid-2 { grid-template-columns: minmax(0, 1fr) !important; gap: 8px; }
  .settings-block .form-row {
    flex-direction: column !important;
    align-items: stretch !important;
    gap: 8px !important;
    width: 100%;
  }
  .settings-block .form-row > .field,
  .settings-block .form-row > input,
  .settings-block .form-row > select,
  .settings-block .form-row > .input,
  .settings-block .form-row > .select,
  .settings-block .form-row > .input-file {
    flex: 1 1 auto !important;
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
  }
  .settings-block .form-row > button,
  #btnUnifiedImport,
  #btnSaveCloudApi,
  #btnImportBenchmark,
  #btnOfflineFileImport {
    width: 100% !important;
    height: 38px !important;
    min-height: 38px !important;
    justify-content: center;
  }
  .settings-block .field > span {
    white-space: normal;
    word-break: break-word;
    line-height: 1.35;
  }
  .fund-chip {
    max-width: 100% !important;
    min-width: 0;
    overflow: hidden;
  }
  .fund-chip b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: calc(100vw - 125px);
    display: inline-block;
    vertical-align: bottom;
  }
  .quick-row {
    flex-wrap: wrap !important;
    gap: 6px;
  }
}



"""

html_doc = f"""<!DOCTYPE html>
<html lang="zh-CN" data-theme="soft">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Fund Analysis">
<meta name="theme-color" content="#f5f7fb">
<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png?v=3">
<link rel="icon" type="image/png" sizes="180x180" href="apple-touch-icon.png?v=3">
<title>Fund Performance Analysis</title>
<style>{CSS}</style>
</head>
<body>
<div id="app"></div>
<script type="application/json" id="DASHBOARD_STATE_PAYLOAD">{state_json}</script>
<script>
{engine_js}
</script>
<script>
{parsers_js}
</script>
<script>
{charts_js}
</script>
<script>
{app_js}
</script>
</body>
</html>
"""

html_path = OUT / 'index.html'
html_bytes = html_doc.encode('utf-8')
html_path.write_bytes(html_bytes)
html_sha256 = hashlib.sha256(html_bytes).hexdigest()
print(f"Built GitHub Pages index.html: {html_path} ({len(html_bytes):,} bytes, SHA-256={html_sha256})")
