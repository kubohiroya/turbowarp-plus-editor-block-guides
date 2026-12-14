# TurboWarp Plus Editor Block Guides

[English](README.md)

Scratch Blocks のコードエリアで、ブロックの場所を示すガイドを描きます（TurboWarp Plus Editor 用）。各ブロックに、ブロックの背後を通る黄色の垂直帯と水平帯を引き、スクロールバーには目印を付けます。画面の外にあるブロックも見つけられます。帯にポインターを重ねると濃くなります。1つのブロックを「選択中」にすると、ほかより強く描きます。

Plus Editor では、比較で変わったブロック（`turbowarp-plus-editor-git`）と、作品全体の検索で一致したブロック（`turbowarp-plus-editor-workbench`）に使います。

## 使い方

```js
import {markWorkspaceBlocks} from '@kubohiroya/turbowarp-plus-editor-block-guides';

// エディターのコードエリア、またはほかの Scratch Blocks のワークスペース。
const guides = markWorkspaceBlocks(workspace, ['blockId1', 'blockId2'], {active: 'blockId2'});
// ...
guides?.dispose();
```

`markWorkspaceBlocks` は、スクロールとズーム（`workspace.translate`）とブロックの変更（変更リスナー）に追従します。ワークスペースから消えたブロックのガイドは消えます。すべて消えたとき（別のスプライトに切り替えたときなど）は、ガイド自体を片付けます。

下位の `attachBlockGuides(surface, targets, readMetrics, readScale, {canvas, active})` は、渡した SVG グループにガイドを描き、`schedule()`（ワークスペースが動いた後）、`resize()`（ブロックが動いた、または表示領域の大きさが変わった後）、`dispose()` を返します。

`markWorkspaceBlocks` が返すハンドルには、`dispose()` のほかに `blockIds()`（印を付けたブロックのうち、まだワークスペースにあるものの ID）があります。ガイドの層には、パッケージが export する `blockGuideBandsClass`（`tw-block-guides`）と `blockGuideScrollMarksClass`（`tw-block-guide-scroll-marks`）のクラスが付きます。

スタイルシートはパッケージがページに自分で加えます。色は `--tw-block-guide-color` と `--tw-block-guide-edge` で変えられます。

## 開発

```sh
npm test               # 単体テスト（jsdom）
npm run test:browser   # ヘッドレス Chromium での位置の確認
```

webpack 4 が変換なしで読めるように、出力は ES2017 にしています。

## ライセンス

MPL-2.0
