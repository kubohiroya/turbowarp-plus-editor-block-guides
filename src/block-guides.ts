// SPDX-License-Identifier: MPL-2.0
/**
 * Yellow guides that point at blocks in a Scratch Blocks workspace: a vertical and a horizontal band
 * through each block, behind the blocks, and a tick for each block on the workspace's scrollbars, so a
 * block can be found even when it is scrolled out of view. Moving the pointer over a band darkens it.
 * One block can be marked active; its guides are drawn stronger than the rest.
 *
 * The guides use only the workspace's DOM: its block canvas and its scrollbar tracks.
 */

export interface BlockGuideMetrics {
    contentLeft?: number;
    contentTop?: number;
    contentWidth?: number;
    contentHeight?: number;
}

export interface BlockGuideOptions {
    /** The canvas the blocks are drawn in. Defaults to the first `.blocklyBlockCanvas` in the surface. */
    canvas?: SVGGElement | null;
    /** The target whose guides are drawn stronger. */
    active?: Element | null;
}

export interface BlockGuides {
    /** Redraw on the next frame, after the workspace scrolled or zoomed. */
    schedule(): void;
    /** Measure the blocks again and redraw, after they moved or the surface changed size. */
    resize(): void;
    dispose(): void;
}

/** The layer behind the blocks that holds the bands. */
export const blockGuideBandsClass = 'tw-block-guides';
/** The layer on each scrollbar track that holds the ticks. */
export const blockGuideScrollMarksClass = 'tw-block-guide-scroll-marks';

const svgNamespace = 'http://www.w3.org/2000/svg';
const styleId = 'tw-block-guides-style';
const bandWidth = 14;
const tickWidth = 5;

const style = `.${blockGuideBandsClass}, .${blockGuideScrollMarksClass} {
    pointer-events: none; fill: var(--tw-block-guide-color, #facc15);
}
.${blockGuideBandsClass} rect { fill-opacity: .25; }
.${blockGuideBandsClass} rect[data-active] { fill-opacity: .45; }
.${blockGuideBandsClass} rect[data-hover] { fill-opacity: .62; }
.${blockGuideScrollMarksClass} { fill-opacity: .8; stroke: var(--tw-block-guide-edge, #986400); stroke-width: .5; }
.${blockGuideScrollMarksClass} rect[data-active] { fill-opacity: 1; stroke-width: 1.5; }
@media (forced-colors: active) {
    .${blockGuideBandsClass}, .${blockGuideScrollMarksClass} { forced-color-adjust: none; }
}`;

function addStyle(document: Document) {
    if (document.getElementById(styleId)) return;
    const element = document.createElement('style');
    element.id = styleId;
    element.textContent = style;
    (document.head ?? document.documentElement).append(element);
}

function guideLayer(document: Document, name: string) {
    const layer = document.createElementNS(svgNamespace, 'g');
    layer.classList.add(name);
    layer.setAttribute('aria-hidden', 'true');
    return layer;
}

function guideRect(layer: SVGGElement) {
    const rect = layer.ownerDocument.createElementNS(svgNamespace, 'rect');
    layer.append(rect);
    return rect;
}

function scrollbarGuides(surface: HTMLElement, horizontal: boolean, count: number, active: number) {
    const axis = horizontal ? 'Horizontal' : 'Vertical';
    const track = surface.querySelector<SVGRectElement>(
        `.blocklyMainWorkspaceScrollbar.blocklyScrollbar${axis} .blocklyScrollbarBackground`);
    if (!track?.parentElement) return;
    const layer = guideLayer(surface.ownerDocument, blockGuideScrollMarksClass);
    track.parentElement.append(layer);
    const position = horizontal ? 'x' : 'y';
    const length = horizontal ? 'width' : 'height';
    const thickness = horizontal ? 'height' : 'width';
    const cross = horizontal ? 'y' : 'x';
    const marks = Array.from({length: count}, () => guideRect(layer));
    marks.forEach((mark, index) => {
        mark.setAttribute(length, String(tickWidth));
        mark.setAttribute(cross, '1');
        mark.setAttribute('rx', '1');
        if (index === active) mark.setAttribute('data-active', '');
    });
    // Draw the active tick last, so the others do not cover it.
    if (marks[active]) layer.append(marks[active]);
    return {
        update(offsets: readonly number[], start = 0, extent = 0) {
            const size = track[length].baseVal.value;
            const inset = Math.max(0, track[thickness].baseVal.value - 2);
            layer.style.display = extent > 0 && size >= tickWidth ? '' : 'none';
            if (layer.style.display) return;
            offsets.forEach((offset, index) => {
                const mark = marks[index];
                const center = (offset - start) * size / extent;
                mark.setAttribute(position, String(Math.max(0, Math.min(size - tickWidth, center - tickWidth / 2))));
                mark.setAttribute(thickness, String(inset));
            });
        },
        dispose: () => layer.remove()
    };
}

/**
 * Draws guides to `targets`, the SVG groups of blocks in the workspace inside `surface`. Draws in the
 * canvas's background coordinate space and maps workspace positions onto the existing scrollbar tracks.
 * `readMetrics` and `readScale` read the workspace's scroll metrics and zoom. Returns nothing when there
 * is no canvas or no target.
 */
export function attachBlockGuides(surface: HTMLElement, targets: readonly Element[],
    readMetrics: () => BlockGuideMetrics | null | undefined, readScale: () => number,
    options: BlockGuideOptions = {}): BlockGuides | undefined {
    const canvas = options.canvas ?? surface.querySelector<SVGGElement>('.blocklyBlockCanvas');
    const window = surface.ownerDocument.defaultView;
    if (!canvas || !window || !targets.length) return;
    addStyle(surface.ownerDocument);
    const layer = guideLayer(surface.ownerDocument, blockGuideBandsClass);
    canvas.before(layer);
    const unique = [...new Set(targets)];
    const active = options.active ? unique.indexOf(options.active) : -1;
    const locations = unique.map((target, index) => {
        // The block's SVG group can include connected blocks and inputs. Its path measures just this block.
        const shape = Array.from(target.children).find(child => child.classList.contains('blocklyPath')) ?? target;
        const vertical = guideRect(layer);
        const horizontal = guideRect(layer);
        vertical.setAttribute('width', String(bandWidth));
        vertical.setAttribute('height', '100%');
        vertical.setAttribute('data-block-guide', 'x');
        horizontal.setAttribute('height', String(bandWidth));
        horizontal.setAttribute('width', '100%');
        horizontal.setAttribute('data-block-guide', 'y');
        if (index === active) {
            vertical.setAttribute('data-active', '');
            horizontal.setAttribute('data-active', '');
        }
        return {shape, vertical, horizontal, point: undefined as DOMPoint | undefined, x: NaN, y: NaN};
    });
    const horizontal = scrollbarGuides(surface, true, locations.length, active);
    const vertical = scrollbarGuides(surface, false, locations.length, active);
    let pointer: {x: number; y: number} | undefined;
    let request: number | undefined;
    let measure = true;

    const updateHover = () => {
        const matrix = pointer && layer.getScreenCTM?.();
        const point = matrix && pointer && new window.DOMPoint(pointer.x, pointer.y).matrixTransform(matrix.inverse());
        for (const item of locations) {
            item.vertical.toggleAttribute('data-hover', !!point && Math.abs(point.x - item.x) <= bandWidth / 2);
            item.horizontal.toggleAttribute('data-hover', !!point && Math.abs(point.y - item.y) <= bandWidth / 2);
        }
    };
    const update = () => {
        request = undefined;
        const canvasMatrix = canvas.getScreenCTM?.();
        const layerMatrix = layer.getScreenCTM?.();
        if (!canvasMatrix || !layerMatrix || !surface.clientWidth || !surface.clientHeight) return;
        const toCanvas = canvasMatrix.inverse();
        const fromCanvas = layerMatrix.inverse().multiply(canvasMatrix);
        const scale = readScale();
        const xs: number[] = [], ys: number[] = [];
        for (const item of locations) {
            if (measure || !item.point) {
                const box = item.shape.getBoundingClientRect();
                item.point = new window.DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(toCanvas);
            }
            const point = item.point.matrixTransform(fromCanvas);
            item.x = point.x;
            item.y = point.y;
            item.vertical.setAttribute('x', String(point.x - bandWidth / 2));
            item.horizontal.setAttribute('y', String(point.y - bandWidth / 2));
            xs.push(item.point.x * scale);
            ys.push(item.point.y * scale);
        }
        measure = false;
        const metrics = readMetrics();
        horizontal?.update(xs, metrics?.contentLeft, metrics?.contentWidth);
        vertical?.update(ys, metrics?.contentTop, metrics?.contentHeight);
        updateHover();
    };
    const schedule = () => {
        if (request === undefined) request = window.requestAnimationFrame(update);
    };
    const move = ({clientX, clientY, pointerType}: PointerEvent) => {
        if (pointerType === 'touch') return;
        pointer = {x: clientX, y: clientY};
        updateHover();
    };
    const leave = () => {pointer = undefined; updateHover();};
    surface.addEventListener('pointermove', move, {capture: true, passive: true});
    surface.addEventListener('pointerleave', leave);
    schedule();
    return {
        schedule,
        resize() {measure = true; schedule();},
        dispose() {
            if (request !== undefined) window.cancelAnimationFrame(request);
            surface.removeEventListener('pointermove', move, true);
            surface.removeEventListener('pointerleave', leave);
            horizontal?.dispose();
            vertical?.dispose();
            layer.remove();
        }
    };
}

/** The part of a Scratch Blocks workspace the guides use. */
export interface GuideWorkspace {
    getParentSvg(): SVGSVGElement | null;
    getCanvas?(): SVGGElement | null;
    getBlockById(id: string): {getSvgRoot(): SVGElement | null} | null;
    getMetrics?(): BlockGuideMetrics | null | undefined;
    scale?: number;
    translate?(x: number, y: number): void;
    addChangeListener(listener: (event: unknown) => void): unknown;
    removeChangeListener(listener: (event: unknown) => void): void;
}

export interface WorkspaceBlockGuides {
    /** The ids of the marked blocks that are still in the workspace. */
    blockIds(): string[];
    dispose(): void;
}

/**
 * Marks blocks in a live workspace, such as the editor's code area, with guides, until `dispose`. The
 * guides follow scrolling, zooming and changes to the blocks. Blocks that leave the workspace lose
 * their guides, and when none is left, for example after switching to another sprite, the guides
 * dispose themselves. Returns nothing when none of the blocks is in the workspace.
 */
export function markWorkspaceBlocks(workspace: GuideWorkspace, blockIds: readonly string[],
    options: {active?: string | null} = {}): WorkspaceBlockGuides | undefined {
    const svg = workspace.getParentSvg();
    const surface = svg?.parentElement;
    const window = surface?.ownerDocument.defaultView;
    if (!svg || !surface || !window) return;
    const ids = [...new Set(blockIds)];
    let guides: BlockGuides | undefined;
    let present: string[] = [];
    let disposed = false;
    let changed: number | undefined;

    const draw = () => {
        guides?.dispose();
        guides = undefined;
        const roots: Element[] = [];
        let active: Element | null = null;
        present = [];
        for (const id of ids) {
            const root = workspace.getBlockById(id)?.getSvgRoot();
            if (!root?.isConnected) continue;
            present.push(id);
            roots.push(root);
            if (id === options.active) active = root;
        }
        if (roots.length) {
            guides = attachBlockGuides(surface, roots, () => workspace.getMetrics?.(), () => workspace.scale ?? 1,
                {canvas: workspace.getCanvas?.(), active});
        }
        return Boolean(guides);
    };
    if (!draw()) return;

    // Scrolling, dragging the workspace and every zoom end in translate, which moves the canvas.
    const translate = workspace.translate;
    const ownTranslate = Object.prototype.hasOwnProperty.call(workspace, 'translate');
    const wrapper = translate && function (this: GuideWorkspace, x: number, y: number) {
        translate.call(this, x, y);
        if (!disposed) guides?.schedule();
    };
    if (wrapper) workspace.translate = wrapper;
    // Blocks move, appear and leave in change events. Several can arrive in one frame.
    // Selecting and clicking are UI events and change nothing on the canvas.
    const listener = (event: unknown) => {
        if (disposed || changed !== undefined || (event as {type?: unknown} | null)?.type === 'ui') return;
        changed = window.requestAnimationFrame(() => {
            changed = undefined;
            if (!disposed && !draw()) handle.dispose();
        });
    };
    workspace.addChangeListener(listener);
    const observer = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(() => guides?.resize()) : undefined;
    observer?.observe(surface);

    const handle: WorkspaceBlockGuides = {
        blockIds: () => present.slice(),
        dispose() {
            if (disposed) return;
            disposed = true;
            if (changed !== undefined) window.cancelAnimationFrame(changed);
            observer?.disconnect();
            workspace.removeChangeListener(listener);
            // Something else may have wrapped translate after us. Then ours stays in the chain and does nothing.
            if (wrapper && workspace.translate === wrapper) {
                if (ownTranslate) workspace.translate = translate;
                else delete workspace.translate;
            }
            guides?.dispose();
            guides = undefined;
            present = [];
        }
    };
    return handle;
}
