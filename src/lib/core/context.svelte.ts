import { createContext } from 'svelte';
import type { VImageEither, Vtf } from 'vtf-js';
import { on } from 'svelte/events';

import { RectEntry } from './file.js';
import { AABB, type RectLike } from './aabb.js';

import { makeSubscriber } from './history/reactive.js';
import { History } from './history/history.js';

import type { Texture } from 'three';
import { TextureSync } from './gpu_sync.svelte.js';
// import { EditorIO } from './file_uploader.js';

// function makeId(type: string, id: number) {
// 	return type + '#' + id;
// }

export interface TextureMaps<T> {
	color?: T;
	normal?: T;
	height?: T;
}

export type ViewportMaps = TextureMaps<Texture>;
export type DocumentMaps = TextureMaps<VImageEither>;

export class ViewportState {
	#mapCacheSubscriber = makeSubscriber();
	#mapCache: ViewportMaps = {};

	/** GPU texture cache. See {@link DocumentState} for the document CPU ones. */
	get mapCache(): Readonly<ViewportMaps> {
		this.#mapCacheSubscriber.use();
		return this.#mapCache;
	}

	enable3d: boolean = $state.raw(false);
	meshScale3d: number = $state.raw(1.0);
	useLighting3d: boolean = $state.raw(true);
	useDxNormals3d: boolean = $state.raw(false);

	setCacheMap(key: keyof ViewportMaps, tex: Texture | undefined) {
		this.#mapCache[key] = tex;
		this.#mapCacheSubscriber.update();
	}
}

export interface AtlasFile {
	name: string;
	width: number;
	height: number;
	maps: DocumentMaps;
	rects: RectLike[];
}

export class EditorState {
	readonly textureSync = new TextureSync(this);
	readonly viewport = new ViewportState();

	#document: DocumentState | undefined = $state.raw();
	get document() {
		return this.#document;
	}

	clearDocument() {
		this.#document = undefined;
	}

	setDocument(document: DocumentState) {
		this.#document = document;
	}
}

export class DocumentState implements AtlasFile {
	#history = new History<string>();
	#selection = new Set<number>();
	#rects: RectEntry[] = [];

	#selectSubscriber = makeSubscriber();
	#rectSubscriber = makeSubscriber();

	public name: string;
	public width: number = $state.raw(1024);
	public height: number = $state.raw(1024);

	public maps: DocumentMaps = $state({});
	public vtf: Vtf | undefined = $state.raw();

	constructor(name: string, rects: RectEntry[]) {
		if (import.meta.env.DEV && name.includes('.'))
			throw Error('FOOTGUN WARNING: Name should not have extension!');
		this.name = name;
		this.#rects = rects;
	}

	static fromAtlasFile(file: AtlasFile): DocumentState {
		const state = new DocumentState(
			file.name,
			file.rects.map((v) => new RectEntry(v)),
		);
		state.width = file.width;
		state.height = file.height;
		state.maps = file.maps;
		return state;
	}

	get selection(): ReadonlySet<number> {
		this.#selectSubscriber.use();
		return this.#selection;
	}

	get rects(): RectEntry[] {
		this.#rectSubscriber.use();
		return this.#rects;
	}

	setRects(rects: RectEntry[]) {
		this.#history.clear();
		this.#rects = rects;
		this.#rectSubscriber.update();
	}

	// setMap(map: keyof DocumentMaps, image?: VImageEither<VPixelArray<ArrayBuffer>>) {
	// 	this.maps[map] = image;
	// }

	mount() {
		return on(document, 'keydown', this._onKeyDown.bind(this));
	}

	undo() {
		this.#history.undo();
	}

	redo() {
		this.#history.redo();
	}

	canUndo() {
		return this.#history.canUndo();
	}
	canRedo() {
		return this.#history.canRedo();
	}

	_validateId(index: number) {
		if (index < 0 || index >= this.#rects.length) throw Error(`Bad index ${index}!`);
	}

	_onKeyDown(event: KeyboardEvent) {
		if (!event.metaKey) return;
		if (event.key !== 'z' && event.key !== 'y') return;
		event.preventDefault();
		event.stopPropagation();

		if (event.key === 'y' || event.shiftKey) {
			this.redo();
		} else {
			this.undo();
		}
	}

	$commitActions() {
		this.#history.commit();
	}

	$clearHistory() {
		this.#history.clear();
	}

	$setMap(key: keyof DocumentMaps, map?: VImageEither) {
		const prev = this.maps[key];

		this.#history.add({
			type: 'set_map_' + key,
			fastMerge: true,
			run: true,

			redo: () => {
				this.maps[key] = map;
			},

			undo: () => {
				this.maps[key] = prev;
			}
		})
	}

	$setSelection(indices: Iterable<number>) {
		const prev = this.#selection;
		const next = new Set(indices);

		for (const v of indices) {
			if (typeof v !== 'number') throw Error('whoops');
			this._validateId(v);
		}

		this.#history.add({
			type: 'set_selection',
			fastMerge: true,
			run: true,

			redo: () => {
				this.#selection = next;
				this.#selectSubscriber.update();
			},
			undo: () => {
				this.#selection = prev;
				this.#selectSubscriber.update();
			},
		});
	}

	$selectionSetAll() {
		this.$setSelection(this.#rects.map((_, i) => i));
	}

	$selectionClear() {
		this.$setSelection([]);
	}

	$selectionAdd(indices: Iterable<number>) {
		const selection = new Set(this.#selection);
		for (const idx of indices) selection.add(idx);
		this.$setSelection(selection);
	}

	$selectionRemove(indices: Iterable<number>) {
		const selection = new Set(this.#selection);
		for (const idx of indices) selection.delete(idx);
		this.$setSelection(selection);
	}

	$selectionToggle(index: number) {
		const selection = new Set(this.#selection);
		if (!selection.delete(index)) selection.add(index);
		this.$setSelection(selection);
	}

	$setRectBounds(entries: Record<number, AABB>) {
		const prev: Record<number, AABB> = {};
		for (const key in entries) {
			prev[key] = new AABB().copy(this.#rects[+key]);
		}

		const next: Record<number, AABB> = {};
		for (const key in entries) {
			next[key] = new AABB().copy(entries[key]);
		}

		this.#history.add({
			type: 'set_rect_bounds',
			fastMerge: false,
			run: true,

			redo: () => {
				for (const key in next) {
					this.#rects[+key].copy(next[key]);
				}
				this.#rectSubscriber.update();
			},
			undo: () => {
				for (const key in prev) {
					this.#rects[+key].copy(prev[key]);
				}
				this.#rectSubscriber.update();
			},
		});
	}

	$setRectFlags(indices: ArrayLike<number>, flags: number, mask: number) {
		const oldFlags = new Uint16Array(indices.length);

		for (let i = 0; i < indices.length; i++) {
			oldFlags[i] = this.#rects[indices[i]].flags;
		}

		this.#history.add({
			type: 'set_rect_flags',
			fastMerge: false,
			run: true,
			redo: () => {
				for (let i = 0; i < indices.length; i++) {
					const rect = this.#rects[indices[i]];
					rect.flags ^= rect.flags & mask;
					rect.flags |= flags & mask;
				}
				this.#rectSubscriber.update();
			},

			undo: () => {
				for (let i = 0; i < indices.length; i++) {
					this.#rects[indices[i]].flags = oldFlags[i];
				}
				this.#rectSubscriber.update();
			},
		});
	}

	$setRects(rects: RectEntry[]) {
		const next = rects;
		const prev = this.#rects;

		this.$selectionClear();

		this.#history.add({
			type: 'set_rects',
			fastMerge: true,
			run: true,

			redo: () => {
				this.#rects = next;
				this.#rectSubscriber.update();
			},
			undo: () => {
				this.#rects = prev;
				this.#rectSubscriber.update();
			},
		});
	}

	$editRects(add: RectEntry[], remove: number[]): number[] {
		const prev = this.#rects;
		const next = new Array<RectEntry>(this.#rects.length + add.length - remove.length);

		// Deselect rects to be removed
		this.$selectionRemove(remove);

		let idx = 0;
		for (let i = 0; i < this.#rects.length; i++) {
			if (remove.includes(i)) continue;
			next[idx] = this.#rects[i];
			if (idx >= next.length) throw Error('oob on remove!!');
			idx++;
		}

		const indicesOut = new Array<number>(add.length);
		for (let i = 0; i < add.length; i++) {
			next[idx] = add[i];
			indicesOut[i] = idx;
			if (idx >= next.length) throw Error('oob on add!!');
			idx++;
		}

		this.#history.add({
			type: 'edit_rects',
			fastMerge: true,
			run: true,

			redo: () => {
				this.#rects = next;
				this.#rectSubscriber.update();
			},
			undo: () => {
				this.#rects = prev;
				this.#rectSubscriber.update();
			},
		});

		return indicesOut;
	}

	$rectsAdd(rects: RectEntry[]) {
		return this.$editRects(rects, []);
	}

	$rectsClone(rects: Iterable<number>): number[] {
		const next = Array.from(rects, (v) => {
			this._validateId(v);
			return new RectEntry(this.#rects[v]);
		});

		return this.$rectsAdd(next);
	}

	$rectsRemove(indices: number[]) {
		this.$editRects([], indices);
	}

	$rectsRemoveSelected() {
		this.$rectsRemove(Array.from(this.selection));
	}
}

export const [getState, setState] = createContext<EditorState>();
