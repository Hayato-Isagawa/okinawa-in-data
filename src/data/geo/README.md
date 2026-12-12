# 都道府県境界データ(prefectures.topojson)

- 取得元: [smartnews-smri/japan-topography](https://github.com/smartnews-smri/japan-topography)
  `data/municipality/topojson/s0001/prefectures.json`(簡素化 0.1% 版、47都道府県)
- 取得日: 2026-07-05
- 元データ: 「国土数値情報(行政区域データ)」(国土交通省) https://nlftp.mlit.go.jp/ksj/
- ライセンス: 国土数値情報ダウンロードサイトコンテンツ利用規約(政府標準利用規約準拠版)。
  CC BY 4.0 互換で、出典記載と編集・加工の明記が条件。
  スマートニュース メディア研究所は加工者クレジット不要と明言(同リポジトリ README)。
- 本サイトでの表記(地図キャプション・データの作り方ページに記載):
  「国土数値情報(行政区域データ)(国土交通省)を加工して作成
  (加工: スマートニュース メディア研究所・当サイト)」
- properties: `N03_001` = 都道府県名(これをキーにデータセットの「区分」列と結合)

# 沖縄県市町村境界データ(okinawa-municipalities.geojson)

- 生成方法: 同リポジトリの全国市区町村版
  `data/municipality/topojson/s0010/N03-21_210101.json`(簡素化 1%)から
  `scripts/geo/extract-okinawa-municipalities.ts` で沖縄県 41 市町村を抽出(2026-07-05)
- **s0001(0.1%)版は使わない**: 座間味村・粟国村・渡名喜村が簡素化で消失する
- 「所属未定地」は除外。properties: `name` = 市町村名、`code` = 団体コード
- 出典・ライセンスは上記(国土数値情報)と同一
- **大東2村(南大東村・北大東村)のみ高精細化済み**(2026-07-06):
  s0010 では主要2島が22〜27頂点で市町村ページの拡大表示に耐えないため、
  国土数値情報 N03-2021 沖縄県 GeoJSON(未簡素化)から
  `scripts/geo/refine-daito-geometry.ts` で取り直して差し替えた
  (Douglas-Peucker 0.0002度、bbox 0.002度未満の岩礁は表示上サブピクセルの
  ため除外、沖大東島は保持)。出典・年版・ライセンスは他の市町村と同一

# 海底の段(okinawa-bathymetry.json)

トップの冒頭と地図の章の立体の沖縄(ADR 0010)の海底と、境界データに無い陸。`scripts/geo/build-bathymetry.mjs` が作る派生データで、手で編集しない。

- 元データ: GEBCO Bathymetric Compilation Group 2026 (2026). The GEBCO_2026 Grid - a continuous terrain model for oceans and land at 15 arc-second intervals. doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa
- ライセンス: GEBCO の格子はパブリックドメイン(GEBCO の Gridded Bathymetry Data のページの Terms of use。2026-12-11 に原文で確認)。出典の表記を求めているので、ページには上の形に「加工して作成」を添える。元の格子はリポに置かない
- 取得: CEDA の OPeNDAP から ASCII で 4 つの帯に分けて取った(2026-12-11 に取得。試作のときに取ったものと sha256 が一致)。`ice_surface_elevation` の elevation を、東経 122.50〜131.80 度・北緯 23.50〜27.50 度で、15 秒角の格子の 4 点に 1 点(1 分角)に間引いている

  ```
  https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc.ascii?elevation%5B<緯度>%5D%5B72600:4:74832%5D
  ```

  `<緯度>` は帯ごとに `27240:4:27476`・`27480:4:27716`・`27720:4:27956`・`27960:4:28200`(band0〜band3)。sha256 は次のとおり

  ```
  7f5d18f389d5972bd10c4f16f249141451371b903e4551d3627bca1a3f1dbb55  band0.ascii
  6438b55609ba5346e60309e63341910b7ecbed44e8aa1cd96b46578f9dfc5060  band1.ascii
  f958babfa0c995fd256febe7bcc2210c582efb3e2ef691c0d8642cfab535e1c5  band2.ascii
  09be67ad28d1254e43c6833e89adc77773593fef95f3dc415c0c6b0f2b2c77c4  band3.ascii
  ```

- 作り直す: `node scripts/geo/build-bathymetry.mjs <band0〜band3.ascii を置いたディレクトリ> 30`
- 加工: 50・200・1000・2000・4000 m の等深線で段の多角形を作る(d3-contour)。座標は小数 3 桁に丸め、0.005 度より近い点を間引く
- 東シナ海の大陸棚: 200 m と 1000 m の段で、その深さより浅いセルが上下左右でつながった塊のうち格子の西端と北端の両方に接するもの(段ごとにちょうど 1 つ)を大陸棚とし、塊の中の 50 m より浅いセル(大正島を含む尖閣諸島のまわり。10 km でまとめてちょうど 3 群)から R km 以内だけを残す。R は 30 km。条件が崩れたらスクリプトが止まる
- 描かない島: 硫黄鳥島(久米島町の多角形のうち、全部の頂点が北緯 27.5 度より北にあるもの)は、冒頭の地図に描かない(`src/lib/explore-scene.ts` の `buildHero`。境界データからは消さない)。ほかの島は、小さな島(北小島・入砂島など)も含めて全部描く(間引くと 3 点に満たない島は細かく間引き直し、それでも描けなければビルドが止まる)。大正島(石垣市)はこの境界データに無いので、島の柱は立たない(下の境界の無い陸として描く)
- 境界の無い陸(`land`): 標高が 0 m を超えるセルのうち、市町村の島のどの辺からも 10 km より離れたものを 10 km でまとめ、等値線で多角形にする。与論島・沖永良部島(鹿児島県)と大正島のちょうど 3 群(セル数 32・9・1)で、3 群でなければスクリプトが止まる。地図では柱の無い灰色の陸として描く。島の近くの陸のセルは、粗い格子が海岸からはみ出した分か、境界データに無い小島として外す(例: 東経 128.349・北緯 26.817 の +7 m の 1 セルは、国頭村の海岸から約 2.9 km)
- 格子の範囲: 東経 122.5〜131.8 度・北緯 23.5〜27.5 度(`grid`)。地図はこの範囲で海底を切るので、切り口に側面と縁の線は描かない
