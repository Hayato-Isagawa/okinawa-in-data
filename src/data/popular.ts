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
