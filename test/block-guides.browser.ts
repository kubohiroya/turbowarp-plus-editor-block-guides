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
    await expect(vertical.nth(0)).toHaveCSS('fill', 'rgb(250, 204, 21)');
    await expect(vertical.nth(0)).toHaveCSS('fill-opacity', '0.25');
    await expect(vertical.nth(1)).toHaveCSS('fill-opacity', '0.45');

    // The ticks sit where the blocks are in the scroll range: block b's centre is at 150 of 300 units.
    const ticks = page.locator('.blocklyScrollbarHorizontal .tw-block-guide-scroll-marks rect');
    await expect(ticks).toHaveCount(2);
    await expect.poll(async () => Number(await ticks.last().getAttribute('x')) + 2.5).toBeCloseTo(390 * 150 / 300, 0);
    await expect(ticks.last()).toHaveCSS('fill-opacity', '1');
    await expect(ticks.first()).toHaveCSS('fill', 'rgb(250, 204, 21)');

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

test('search bands fit the path through zoom and pan, keeping other matches faint even on hover', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent(html);
    const library = await readFile(new URL('../dist/block-guides.js', import.meta.url), 'utf8');
    await page.addScriptTag({type: 'module', content: `${library}
        const canvas = document.querySelector('.blocklyBlockCanvas');
        // The comparison view may have loaded the previous shared stylesheet first.
        document.head.insertAdjacentHTML('beforeend',
            '<style id="tw-block-guides-style">.tw-block-guides, .tw-block-guide-scroll-marks {fill:#facc15} .tw-block-guides rect[data-active] {fill-opacity:.45}</style>');
        const a = document.querySelector('#a');
        a.insertAdjacentHTML('beforeend', '<g><rect y="22" width="100" height="90"/></g>');
        const copy = a.cloneNode(true);
        copy.id = 'copy';
        copy.style.display = 'none';
        canvas.append(copy);
        window.handle = attachBlockGuides(document.querySelector('#surface'), [a, copy, document.querySelector('#b')],
            () => ({contentWidth: 400, contentHeight: 300}), () => 1, {active: document.querySelector('#b'), matchBounds: true});
    `});
    const secondary = page.locator('.tw-block-guide-secondary');
    await expect(secondary.locator('rect')).toHaveCount(4);
    await expect(secondary).toHaveCSS('opacity', '0.12');
    await expect(page.locator('[data-block-guide="x"][data-active]')).toHaveCSS('fill', 'rgb(250, 204, 21)');
    for (const axis of ['Horizontal', 'Vertical']) {
        const ticks = page.locator(`.blocklyScrollbar${axis} .tw-block-guide-scroll-marks rect`);
        await expect(ticks.first()).toHaveCSS('fill', 'rgb(189, 189, 189)');
        await expect(ticks.first()).toHaveCSS('stroke', 'rgb(128, 128, 128)');
        await expect(ticks.last()).toHaveCSS('fill', 'rgb(250, 204, 21)');
    }
    await expect(page.locator('[data-block-guide="x"][data-active]')).toHaveCSS('fill-opacity', '0.5');
    const vertical = secondary.locator('[data-block-guide="x"]').first();
    const horizontal = secondary.locator('[data-block-guide="y"]').first();
    const fits = async () => {
        const box = await page.locator('#a > path').boundingBox();
        await expect.poll(() => vertical.boundingBox()).toMatchObject({x: box!.x, width: box!.width});
        await expect.poll(() => horizontal.boundingBox()).toMatchObject({y: box!.y, height: box!.height});
    };
    await fits();
    await expect.poll(() => secondary.locator('[data-block-guide="x"]').last().boundingBox())
        .toMatchObject({x: 45, width: 60});
    await page.mouse.move(47, 3);
    await expect(vertical).toHaveCSS('fill', 'rgb(128, 128, 128)');
    await expect(horizontal).toHaveCSS('fill', 'rgb(128, 128, 128)');
    await expect(vertical).toHaveCSS('fill-opacity', '0.7');
    await expect(horizontal).toHaveCSS('fill-opacity', '0.5');
    await page.evaluate(() => {
        document.querySelector('.blocklyBlockCanvas')!.setAttribute('transform', 'translate(80,50) scale(0.75)');
        (window as unknown as {handle: {schedule(): void}}).handle.schedule();
    });
    await fits();
    await expect(vertical).toHaveCSS('fill-opacity', '0.5');
    await expect(page.locator('[data-block-guide="x"][data-active]')).toHaveAttribute('width', '45');
    await expect(page.locator('[data-block-guide="y"][data-active]')).toHaveAttribute('height', '22.5');
});
