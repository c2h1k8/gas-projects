/**
 * 家計簿DB（money API）連携。
 *
 * 新規の支出/収入は money API へ「未確認(CONFIRMED=0)」で登録する
 * （Notion からカットオーバー済み）。money 側は画面の「未確認」タブで
 * 確認・確定するまで本体集計に入らない。
 * カテゴリ/支払先/支払方法は「名前」で送り、サーバが既存マスタからコード解決する
 * （無ければ NULL＝確定時に割り当て）。ペイロードは Notion のページ構造とは独立。
 *
 * 設定（スクリプトプロパティ）:
 *   MONEY_API_URL   … 例 https://your-money-api.example.com
 *   MONEY_API_TOKEN … Bearer トークン
 * 未設定なら送信はスキップ（null 返却）＝安全に無効化できる。
 */
const MoneyApi = (() => {
  const _fmtDate = (d) => {
    if (!d) return null;
    if (Object.prototype.toString.call(d) === '[object Date]') {
      return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    return String(d).slice(0, 10); // 'YYYY-MM-DD' or 'YYYY-MM-DDT...'
  };

  const _creds = () => {
    const base = Props.getValue(PKeys.MONEY_API_URL);
    const token = Props.getValue(PKeys.MONEY_API_TOKEN);
    if (!base || !token) {
      Logger.log('[MoneyApi] URL/TOKEN 未設定のため送信スキップ');
      return null;
    }
    return { base, token };
  };

  const _request = (method, path, payload) => {
    const c = _creds();
    if (!c) return null;
    const opt = {
      method,
      contentType: 'application/json',
      headers: { Authorization: `Bearer ${c.token}` },
      muteHttpExceptions: true,
    };
    if (payload !== undefined) opt.payload = JSON.stringify(payload);
    const res = UrlFetchApp.fetch(`${c.base}${path}`, opt);
    return { code: res.getResponseCode(), text: res.getContentText() };
  };

  // 登録系: 成功時は作成された uuid（文字列）を返す。失敗/未設定は null。
  const _register = (kind, payload, label) => {
    const r = _request('post', `/api/${kind}`, payload);
    if (!r) return null;
    const ok = r.code >= 200 && r.code < 300;
    Logger.log(`[MoneyApi] ${kind} ${label} -> ${r.code}${ok ? '' : ' ' + r.text}`);
    if (!ok) return null;
    try { return JSON.parse(r.text).uuid || null; } catch (e) { return null; }
  };

  /**
   * 支出を「未確認」で登録する。confirmed は送らない＝サーバ既定(未確認0)。
   * @return {string|null} 作成された uuid（成功時）
   */
  const registerSpending = ({ name, date, amount, category, methodPay, payee, url, note, expenseRatio, fixedCostId, fixedCostYm }) =>
    _register('spending', {
      date: _fmtDate(date), name, amount,
      category: category || null, method_pay: methodPay || null, payee: payee || null,
      url: url || null, note: note || null, expense_ratio: expenseRatio || 0,
      fixed_cost_id: fixedCostId || null, fixed_cost_ym: fixedCostYm || null,
    }, name);

  /**
   * 収入を「未確認」で登録する。
   * カテゴリは支出とは別のマスタ（KIND='INCOME_CATEGORY'）だが、支出と同じく
   * 「名前」で送ればサーバが解決する。**未カテゴリだと money 側で確定できない**
   * （確定の必須項目）ので、判っているものは必ず載せる。
   * 入金口座（account）も名前で送る（money の口座＝銀行・現金のどれか。それ以外の名前は空になる）。
   * @return {string|null} uuid
   */
  const registerIncome = ({ name, date, amount, category, account, note, fixedCostId, fixedCostYm }) =>
    _register('income', {
      date: _fmtDate(date), name, amount,
      category: category || null, note: note || null,
      ...(account === undefined ? {} : { account: account || null }),
      fixed_cost_id: fixedCostId || null, fixed_cost_ym: fixedCostYm || null,
    }, name);

  /**
   * 支出を検索する（DSL: POST /api/spending/search）。
   * 名前/カテゴリ/支払先/支払方法/期間/未確認を **すべてサーバ側で絞り込む**
   * @param {object} cond {uuid, title, nameEndsWith, category, methodPay, payee, from, to, unfinished}
   * @return {Array<object>} /api/spending items（日付降順・金額昇順）
   */
  const searchSpending = (cond) => {
    cond = cond || {};
    const filters = [];
    if (cond.uuid) filters.push({ field: 'uuid', operator: 'eq', value: cond.uuid });
    if (cond.from) filters.push({ field: 'date', operator: 'gte', value: _fmtDate(cond.from) });
    if (cond.to) filters.push({ field: 'date', operator: 'lte', value: _fmtDate(cond.to) });
    if (cond.title) filters.push({ field: 'name', operator: 'eq', value: cond.title });
    if (cond.nameEndsWith) filters.push({ field: 'name', operator: 'endsWith', value: cond.nameEndsWith });
    if (cond.category) filters.push({ field: 'category', operator: 'eq', value: cond.category });
    if (cond.methodPay) filters.push({ field: 'method_pay', operator: 'eq', value: cond.methodPay });
    if (cond.payee) filters.push({ field: 'payee', operator: 'eq', value: cond.payee });
    if (cond.unfinished) filters.push({ field: 'confirmed', operator: 'eq', value: 0 });
    const r = _request('post', '/api/spending/search', { filters, sort: ['-date', 'amount'] });
    if (!r || r.code < 200 || r.code >= 300) return [];
    try { return JSON.parse(r.text).items || []; } catch (e) { return []; }
  };

  /**
   * 収入を検索する（DSL: POST /api/income/search）。
   * 名前/カテゴリ/期間/未確認を **すべてサーバ側で絞り込む**（支出と同じ形）。
   * @param {object} cond {title, category, from, to, unfinished}
   * @return {Array<object>} /api/income items（日付降順・金額昇順）
   */
  const searchIncome = (cond) => {
    cond = cond || {};
    const filters = [];
    if (cond.from) filters.push({ field: 'date', operator: 'gte', value: _fmtDate(cond.from) });
    if (cond.to) filters.push({ field: 'date', operator: 'lte', value: _fmtDate(cond.to) });
    if (cond.title) filters.push({ field: 'name', operator: 'eq', value: cond.title });
    if (cond.category) filters.push({ field: 'category', operator: 'eq', value: cond.category });
    if (cond.unfinished) filters.push({ field: 'confirmed', operator: 'eq', value: 0 });
    const r = _request('post', '/api/income/search', { filters, sort: ['-date', 'amount'] });
    if (!r || r.code < 200 || r.code >= 300) return [];
    try { return JSON.parse(r.text).items || []; } catch (e) { return []; }
  };

  const _update = (kind, uuid, payload, label) => {
    const r = _request('patch', `/api/${kind}/${uuid}`, payload);
    const ok = !!r && r.code >= 200 && r.code < 300;
    Logger.log(`[MoneyApi] update ${kind} ${label} -> ${r ? r.code : 'skip'}${(ok || !r) ? '' : ' ' + r.text}`);
    return ok;
  };
  /** 支出を更新する（カテゴリ/支払先/支払方法は名前でOK＝サーバ解決）。@return {boolean} */
  const updateSpending = (uuid, { name, date, amount, category, methodPay, payee, url, note, expenseRatio }) =>
    _update('spending', uuid, {
      date: _fmtDate(date), name, amount,
      category: category || null, method_pay: methodPay || null, payee: payee || null,
      url: url || null, note: note || null, expense_ratio: expenseRatio || 0,
    }, name);
  /**
   * 収入を更新する（カテゴリ・入金口座は名前でOK＝サーバ解決）。
   * 入金口座は**渡された時だけ送る**＝送らなければ money 側の値をそのまま残す
   * （口座を持たない呼び出し元から更新して、アプリで付けた口座を消さない）。
   * @return {boolean}
   */
  const updateIncome = (uuid, { name, date, amount, category, account, note }) =>
    _update('income', uuid, {
      date: _fmtDate(date), name, amount,
      category: category || null, note: note || null,
      ...(account === undefined ? {} : { account: account || null }),
    }, name);

  /** 支出を削除する。@return {boolean} */
  const deleteSpending = (uuid) => {
    const r = _request('delete', `/api/spending/${uuid}`);
    return !!r && r.code >= 200 && r.code < 300;
  };
  /** 収入を削除する。@return {boolean} */
  const deleteIncome = (uuid) => {
    const r = _request('delete', `/api/income/${uuid}`);
    return !!r && r.code >= 200 && r.code < 300;
  };

  /**
   * LINE 通知を money 経由で1通送る（POST /api/notify/push）。
   *
   * 直接 LINE へ投げると money の T_NOTIFY_LOG に載らず、画面の残枠（チャンネル単位で
   * 月200通）が実際より多く見える。送信そのものを money に任せて数える場所を1つに保つ。
   * 送れなかった場合の直送は呼び出し側（LocalUtils）の判断。
   * @param {string} kind T_NOTIFY_LOG.KIND（サーバの許可リストにあるもの）
   * @param {object} message LINE のメッセージオブジェクト（text / flex）
   * @return {boolean} money 経由で送れたか
   */
  const pushNotify = (kind, message, level = 'info') => {
    const r = _request('post', '/api/notify/push', { kind, message, level });
    if (!r) return false;
    const ok = r.code >= 200 && r.code < 300;
    Logger.log(`[MoneyApi] notify ${kind} -> ${r.code}${ok ? '' : ' ' + r.text}`);
    return ok;
  };

  /**
   * FX の約定を1件登録する（POST /api/fx/fills）。新規か決済かは money が振り分ける
   * （反対の売買の未決済が無ければ新規、あれば確認待ち）。同じ注文番号がもうあれば何もしない。
   * 通貨ペアは**名前**（"USD/JPY"）で送る＝money が M_CODE_MASTER から引く（カテゴリなどと同じく名前で送り、どの表から引くかは money が決める）。
   * 売買は buy / sell（money は区分も売買も番号ではなく値で持つ）。
   * @param {{orderNum, tradeDate, pair, direction, lot, price}} f
   * @return {{created: boolean, kind?: 'entry'|'pending'}|null} 失敗/未設定は null
   */
  const registerFxFill = (f) => {
    const r = _request('post', '/api/fx/fills', {
      order_num: f.orderNum, trade_date: f.tradeDate, pair: f.pair,
      direction: f.direction, lot: f.lot, price: f.price,
    });
    if (!r) return null;
    const ok = r.code >= 200 && r.code < 300;
    Logger.log(`[MoneyApi] fx fill ${f.orderNum} -> ${r.code}${ok ? ' ' + r.text : ' ' + r.text}`);
    if (!ok) return null;
    try { return JSON.parse(r.text); } catch (e) { return null; }
  };

  /** money の画面の URL（通知カードのリンク用）。未設定なら null */
  const appUrl = (hash) => {
    const base = Props.getValue(PKeys.MONEY_API_URL);
    return base ? `${base.replace(/\/$/, '')}/${hash || ''}` : null;
  };

  /**
   * スプレッドシート マスタ更新用の名称リストを取得する。
   * categories は支出カテゴリ（money 側は専用の表 M_EXPENSE_CATEGORY）、incomeCategories は
   * 収入カテゴリ（M_CODE_MASTER の KIND='INCOME_CATEGORY'）＝軸が違う別マスタなので混ぜない。
   * methodPay は支出の支払方法として選べる名前（残高だけの口座は含まない）、accounts は
   * 収入の入金口座として選べる名前（銀行・現金）。
   * @return {object} {spendingNames, incomeNames, categories, incomeCategories, payees, methodPay, accounts}
   */
  const getMasters = () => {
    const r = _request('get', '/api/masters');
    if (!r || r.code < 200 || r.code >= 300) return {};
    try { return JSON.parse(r.text) || {}; } catch (e) { return {}; }
  };

  return {
    registerSpending, registerIncome,
    searchSpending, searchIncome,
    updateSpending, updateIncome,
    deleteSpending, deleteIncome,
    getMasters, pushNotify,
    registerFxFill, appUrl,
  };
})();
