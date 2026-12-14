# TurboWarp Plus Editor Block Guides

[日本語](README.ja.md)

Guides that point at blocks in a Scratch Blocks workspace, for TurboWarp Plus Editor. Each block gets a yellow vertical band and a yellow horizontal band behind the blocks, and a tick on each scrollbar, so it can be found even when it is scrolled out of view. Pointing at a band darkens it. One block can be marked active and is drawn stronger than the rest.

Plus Editor uses the guides for the changed blocks in a comparison (`turbowarp-plus-editor-git`) and for the matches of the project search (`turbowarp-plus-editor-workbench`).

## Use

```js
import {markWorkspaceBlocks} from '@kubohiroya/turbowarp-plus-editor-block-guides';

// The editor's code area, or any other Scratch Blocks workspace.
const guides = markWorkspaceBlocks(workspace, ['blockId1', 'blockId2'], {active: 'blockId2'});
// ...
guides?.dispose();
```

`markWorkspaceBlocks` follows scrolling and zooming (through `workspace.translate`) and changes to the blocks (through a change listener). Blocks that leave the workspace lose their guides; when none is left, for example after switching to another sprite, the guides dispose themselves.

`attachBlockGuides(surface, targets, readMetrics, readScale, {canvas, active})` is the lower level: it draws guides to the given SVG groups and returns `schedule()` to call after the workspace moved, `resize()` after the blocks moved or the surface changed size, and `dispose()`.

`markWorkspaceBlocks` returns a handle with `blockIds()`, the ids of the marked blocks that are still in the workspace, and `dispose()`. The layers carry the classes `blockGuideBandsClass` (`tw-block-guides`) and `blockGuideScrollMarksClass` (`tw-block-guide-scroll-marks`), which the package exports.

The package adds its stylesheet to the page itself. `--tw-block-guide-color` and `--tw-block-guide-edge` change the colours.

## Development

```sh
npm test               # unit tests (jsdom)
npm run test:browser   # positions in headless Chromium
```

The output targets ES2017 so that webpack 4 can read it without transpiling.

## License

MPL-2.0
