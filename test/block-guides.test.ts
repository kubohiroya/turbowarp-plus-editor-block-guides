import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {attachBlockGuides, blockGuideBandsClass, blockGuideScrollMarksClass, markWorkspaceBlocks,
    type GuideWorkspace} from '../dist/block-guides.js';

// jsdom has no SVG geometry, so these tests check the guides' elements and lifetime. The positions are
// checked in a real browser by block-guides.browser.ts.
function page() {
    const dom = new JSDOM(`<!doctype html><div id="surface"><svg class="blocklySvg">
        <g class="blocklyWorkspace"><g class="blocklyBlockCanvas">
            <g id="a"><path class="blocklyPath"/></g><g id="b"><path class="blocklyPath"/></g><g id="c"><path class="blocklyPath"/></g>
        </g></g></svg>
        <svg class="blocklyScrollbarHorizontal blocklyMainWorkspaceScrollbar"><g><rect class="blocklyScrollbarBackground"/></g></svg>
        <svg class="blocklyScrollbarVertical blocklyMainWorkspaceScrollbar"><g><rect class="blocklyScrollbarBackground"/></g></svg>
    </div>`, {pretendToBeVisual: true});
    const document = dom.window.document;
    const surface = document.getElementById('surface') as unknown as HTMLElement;
    const block = (id: string) => document.getElementById(id) as unknown as Element;
    return {dom, document, surface, block};
}

test('each block gets a vertical and a horizontal band behind the blocks, and a tick on each scrollbar', () => {
    const {document, surface, block} = page();
    const guides = attachBlockGuides(surface, [block('a'), block('b'), block('a')], () => undefined, () => 1, {active: block('b')});
    assert.ok(guides);
    const bands = document.querySelector(`.${blockGuideBandsClass}`)!;
    assert.equal(bands.nextElementSibling?.classList.contains('blocklyBlockCanvas'), true, 'the bands are drawn before the blocks');
    assert.equal(bands.getAttribute('aria-hidden'), 'true');
    assert.deepEqual([...bands.children].map(rect => rect.getAttribute('data-block-guide')), ['x', 'y', 'x', 'y']);
    assert.deepEqual([...bands.children].map(rect => rect.hasAttribute('data-active')), [false, false, true, true]);
    const ticks = document.querySelectorAll(`.${blockGuideScrollMarksClass}`);
    assert.equal(ticks.length, 2);
    for (const layer of ticks) {
        assert.equal(layer.children.length, 2);
        assert.equal(layer.lastElementChild!.hasAttribute('data-active'), true, 'the active tick is drawn on top');
    }
    assert.equal(document.querySelectorAll('#tw-block-guides-style').length, 1);
    attachBlockGuides(surface, [block('c')], () => undefined, () => 1)!.dispose();
    assert.equal(document.querySelectorAll('#tw-block-guides-style').length, 1, 'the stylesheet is added once');
    guides.dispose();
    assert.equal(document.querySelector(`.${blockGuideBandsClass}, .${blockGuideScrollMarksClass}`), null);
});

test('no guides are drawn without a canvas or a block', () => {
    const {document, surface, block} = page();
    assert.equal(attachBlockGuides(surface, [], () => undefined, () => 1), undefined);
    document.querySelector('.blocklyBlockCanvas')!.remove();
    assert.equal(attachBlockGuides(surface, [block('a')], () => undefined, () => 1), undefined);
});

function workspace(document: Document) {
    const listeners = new Set<(event: unknown) => void>();
    const translations: [number, number][] = [];
    class Workspace implements GuideWorkspace {
        removed = new Set<string>();
        getParentSvg() {return document.querySelector('svg.blocklySvg') as unknown as SVGSVGElement;}
        getCanvas() {return document.querySelector('.blocklyBlockCanvas') as unknown as SVGGElement;}
        getBlockById(id: string) {
            const root = this.removed.has(id) ? null : document.getElementById(id) as unknown as SVGElement | null;
            return root && {getSvgRoot: () => root};
        }
        translate(x: number, y: number) {translations.push([x, y]);}
        addChangeListener(listener: (event: unknown) => void) {listeners.add(listener);}
        removeChangeListener(listener: (event: unknown) => void) {listeners.delete(listener);}
        emit(event: unknown) {for (const listener of [...listeners]) listener(event);}
    }
    return {workspace: new Workspace(), listeners, translations};
}
const frame = (window: Window) => new Promise(resolve => window.requestAnimationFrame(resolve));

test('marked blocks keep their guides while the workspace changes, and lose them when they leave', async () => {
    const {dom, document} = page();
    const {workspace: space, listeners, translations} = workspace(document);
    const marks = markWorkspaceBlocks(space, ['a', 'missing', 'b'], {active: 'b'});
    assert.ok(marks);
    assert.deepEqual(marks.blockIds(), ['a', 'b']);
    assert.equal(Object.hasOwn(space, 'translate'), true, 'scrolling is followed through translate');
    space.translate(3, 4);
    assert.deepEqual(translations, [[3, 4]], 'the workspace still moves');
    assert.equal(listeners.size, 1);
    const bands = () => document.querySelectorAll(`.${blockGuideBandsClass} rect`).length;
    assert.equal(bands(), 4);

    space.emit({type: 'ui'});
    space.removed.add('a');
    await frame(dom.window as unknown as Window);
    assert.deepEqual(marks.blockIds(), ['a', 'b'], 'selecting and clicking change nothing');

    space.emit({type: 'delete'});
    await frame(dom.window as unknown as Window);
    assert.deepEqual(marks.blockIds(), ['b']);
    assert.equal(bands(), 2);
    assert.equal(document.querySelectorAll(`.${blockGuideBandsClass}`).length, 1, 'the old guides are removed');

    // Switching to another sprite replaces every block.
    space.removed.add('b');
    space.emit({type: 'delete'});
    await frame(dom.window as unknown as Window);
    assert.deepEqual(marks.blockIds(), []);
    assert.equal(bands(), 0);
    assert.equal(listeners.size, 0);
    assert.equal(Object.hasOwn(space, 'translate'), false, 'the workspace gets its own translate back');
});

test('disposing restores the workspace, and keeps a translate wrapped after the guides in place', () => {
    const {document} = page();
    const {workspace: space, listeners} = workspace(document);
    assert.equal(markWorkspaceBlocks(space, ['missing']), undefined);
    assert.equal(listeners.size, 0);
    const marks = markWorkspaceBlocks(space, ['a'])!;
    const ours = space.translate;
    const later = function (this: GuideWorkspace, x: number, y: number) {ours.call(this, x, y);};
    space.translate = later;
    marks.dispose();
    assert.equal(space.translate, later);
    assert.equal(listeners.size, 0);
    assert.equal(document.querySelector(`.${blockGuideBandsClass}`), null);
    marks.dispose();
});
