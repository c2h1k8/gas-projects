const Constants = (function () {
  return {
    PROPERTY_FX: {
      TITLE: '月',
    },
    PROPERTY_TODO: {
      TASK: 'タスク',
      LIMIT: '期日',
      TAG: 'タグ',
      COMPLETE: '完了',
    },
    SHEET_NAME_REGIST: '家計簿登録',
    SHEET_MASTER: {
      NAME: 'マスタ',
      ROW: {
        CHK: 1,
        HEADER: 2,
        DATA: 3,
      },
      // 収入カテゴリ(E)は支出カテゴリ(D)の隣。money 側が支出カテゴリ（M_EXPENSE_CATEGORY）と
      // 収入カテゴリ（M_CODE_MASTER の KIND='INCOME_CATEGORY'）を別のマスタで持つのに合わせる
      // （収入は未カテゴリだと money 側で確定できないので、選択肢がここに要る）。
      COL: {
        CHK_TARGET: 1,
        TITLE_SPENDING: 2,
        TITLE_INCOME: 3,
        EXPENSE_CATEGORY: 4,
        INCOME_CATEGORY: 5,
        PAYEE: 6,
        METHOD_PAY: 7,
        LINE_CATEGORY: 8,
        LINE_METHOD_PAY: 9,
        EXCEPT_WORD: 10,
        // 収入の入金口座（money の口座のうち銀行・現金）。既存の列を動かさないよう末尾に足す
        ACCOUNT: 11,
      },
      RNG_NAME: {
        EXCEPT_WORD: '除外ワード',
        LINE_CATEGORY: 'Lineカテゴリ',
        LINE_METHOD_PAY: 'Line支払方法',
      },
    },
  }
})();
