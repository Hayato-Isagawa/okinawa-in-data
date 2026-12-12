/**
 * トップの「よく見られているデータセット」。閲覧の多い順に並べたデータセットの id と、数えた期間。
 * 閲覧数はリポに置かない(順位だけ)。元はファミリーのアクセス解析(非公開)の日次の記録で、
 * データセットのページ(/datasets/<id>/)の閲覧数を期間の全日で足して並べた。
 * 月次の棚卸しで数え直して更新する。取り下げたデータセットが残っているとビルドが止まる
 * (getDataset が見つからないと例外を投げる)。
 */
export const POPULAR_PERIOD = { from: "2026-07-27", to: "2026-12-05" } as const;

export const POPULAR_DATASET_IDS = [
  "gakuryoku-chosa-r7-todofuken",
  "gakko-jido-okinawa-shichoson",
  "shonika-ishi-r6-todofuken",
  "shingaku-ritsu-todofuken",
] as const;

/**
 * 県内の地図の指標(`src/lib/indicators.ts` の `tab: "okinawa"`)の key を、閲覧の多い順に並べたもの。
 * 各指標が引くデータセットのページの閲覧数を、上の POPULAR_PERIOD の全日で足して並べた(数は置かない)。
 * 同じデータセットを引く指標(平均寿命の男と女)と、同じ数の指標は、indicators.ts の順に並べる。
 * トップの冒頭は、この並びの先頭の、高さを付けられる指標を立てる。地図の章の指標のボタンもこの順に並ぶ。
 * 月次の棚卸しで上と一緒に数え直す。
 * 県内の指標の集合と一致しないとビルドが止まる(explore-scene.ts の indicatorsByViews)
 */
export const POPULAR_INDICATOR_KEYS = [
  "okinawa-nensho-ratio",
  "okinawa-boshi-setai",
  "okinawa-heikin-jumyo-male",
  "okinawa-heikin-jumyo-female",
  "okinawa-kanzen-shitsugyo",
  "okinawa-shugaku-enjo",
  "okinawa-shotoku",
  "okinawa-hoiku-taiki",
] as const;
