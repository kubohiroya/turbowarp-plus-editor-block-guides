import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {chromium, expect, type Locator} from '@playwright/test';

// A workspace drawn the way Scratch Blocks draws one: blocks in a scaled and translated canvas, and
// the scrollbar tracks beside it. The canvas transform stands in for scrolling and zooming.
const html = `<!doctype html><style>body{margin:0}#surface{position:relative;width:400px;height:300px;overflow:hidden}
svg{position:absolute;left:0;top:0}</style>
<div id="surface"><svg class="blocklySvg" width="400" height="300">
  <g class="blocklyWorkspace"><g class="blocklyBlockCanvas" transform="translate(30,20) scale(1.5)">
    <g id="a" transform="translate(10,10)"><path class="blocklyPath" d="M0 0h40v20h-40z"/></g>
    <g id="b" transform="translate(120,90)"><path class="blocklyPath" d="M0 0h60v30h-60z"/></g>
  </g></g></svg>
  <svg class="blocklyScrollbarHorizontal blocklyMainWorkspaceScrollbar" width="390" height="11" style="top:289px">
    <g><rect class="blocklyScrollbarBackground" width="390" height="11"/></g></svg>
  <svg class="blocklyScrollbarVertical blocklyMainWorkspaceScrollbar" width="11" height="290" style="left:389px">
    <g><rect class="blocklyScrollbarBackground" width="11" height="290"/></g></svg>
</div>`;

const center = (locator: Locator, axis: 'x' | 'y') => locator.evaluate((element, direction) => {
    const box = element.getBoundingClientRect();
    return direction === 'x' ? box.x + box.width / 2 : box.y + box.height / 2;
}, axis);

test('the guides line up with the blocks, follow the workspace and mark the active block', async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 500, height: 400}});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(html);
    const library = await readFile(new URL('../dist/block-guides.js', import.meta.url), 'utf8');
    await page.addScriptTag({type: 'module', content: `${library}\nwindow.guides = {markWorkspaceBlocks};`});
    await page.waitForFunction(() => 'guides' in window);
    await page.evaluate(() => {
        const canvas = document.querySelector('.blocklyBlockCanvas')!;
        let scale = 1.5;
        const workspace = {
            scale,
            getParentSvg: () => document.querySelector('svg.blocklySvg'),
            getCanvas: () => canvas,
            getBlockById: (id: string) => ({getSvgRoot: () => document.getElementById(id)}),
            getMetrics: () => ({contentLeft: 0, contentTop: 0, contentWidth: 300 * scale, contentHeight: 200 * scale}),
            translate(x: number, y: number) {canvas.setAttribute('transform', `translate(${x},${y}) scale(${scale})`);},
            addChangeListener() {},
            removeChangeListener() {}
        };
        Object.assign(window, {workspace});
        (window as unknown as {guides: {markWorkspaceBlocks: Function}}).guides.markWorkspaceBlocks(workspace, ['a', 'b'], {active: 'b'});
    });

    const vertical = page.locator('[data-block-guide="x"]');
    const horizontal = page.locator('[data-block-guide="y"]');
    await expect(vertical).toHaveCount(2);
    const blocks = [page.locator('#a > path'), page.locator('#b > path')];
    const aligned = async () => {
        for (const [index, block] of blocks.entries()) {
            await expect.poll(async () => Math.abs(await center(vertical.nth(index), 'x') - await center(block, 'x'))).toBeLessThan(1);
            await expect.poll(async () => Math.abs(await center(horizontal.nth(index), 'y') - await center(block, 'y'))).toBeLessThan(1);
        }
    };
    await aligned();
    await expect(vertical.nth(0)).toHaveCSS('fill-opacity', '0.25');
    await expect(vertical.nth(1)).toHaveCSS('fill-opacity', '0.45');

    // The ticks sit where the blocks are in the scroll range: block b's centre is at 150 of 300 units.
    const ticks = page.locator('.blocklyScrollbarHorizontal .tw-block-guide-scroll-marks rect');
    await expect(ticks).toHaveCount(2);
    await expect.poll(async () => Number(await ticks.last().getAttribute('x')) + 2.5).toBeCloseTo(390 * 150 / 300, 0);
    await expect(ticks.last()).toHaveCSS('fill-opacity', '1');

    // Scrolling moves the canvas through translate, and the bands move with the blocks.
    await page.evaluate(() => (window as unknown as {workspace: {translate(x: number, y: number): void}}).workspace.translate(-40, 5));
    await aligned();

    // Pointing at a band darkens it.
    const x = await center(vertical.nth(0), 'x');
    await page.mouse.move(x, 3);
    await expect(vertical.nth(0)).toHaveCSS('fill-opacity', '0.62');
    await expect(horizontal.nth(0)).toHaveCSS('fill-opacity', '0.25');
    assert.deepEqual(errors, []);
});
