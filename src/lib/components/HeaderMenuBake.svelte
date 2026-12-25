<script lang="ts">
	import MenuItem from './menu/MenuItem.svelte';
	import { getState } from '$lib/core/context.svelte.js';
	import Picker from './pickers/Picker.svelte';
	import PickerMultiple from './pickers/PickerMultiple.svelte';
	import { onMount } from 'svelte';
	import { BakeMode, Baker } from '$lib/core/viewport/baker';
	import Button from './buttons/Button.svelte';
	import Numeric from './inputs/Numeric.svelte';
	import Checkbox from './inputs/Checkbox.svelte';

	import Styles from '$lib/css/components/menu.module.scss';

	import { setFileExt } from '$lib/core/file_uploader.js';
	import { download } from '$lib/core/file_downloader.js';

	const editor = getState();

	function opt(name: string, out: { on: boolean }, desc?: string) {
		return {
			name,
			desc,
			get value() { return out.on },
			set value(v) { out.on = v; },
		}
	}

	const options = $state({
		common: {
			scale: 1,
		},

		bake: {
			radius: 0.0,
			bevel: 8.0,
			expo: 1.8,
			extendEdges: false,
			directx: false,
		},

		height: {
			on: true,
		},
		normals: {
			on: true,
		},
	});

	let heightBaker: Baker;
	let normalBaker: Baker;
	let heightCanvas: HTMLCanvasElement;
	let normalCanvas: HTMLCanvasElement;

	const scaleGetSet = {
		get value() {
			return 2 + Math.log2(options.common.scale);
		},
		set value(v: number) {
			options.common.scale = 2 ** (v - 2);
		}
	}

	onMount(() => {
		heightBaker = new Baker(heightCanvas, BakeMode.Height);
		normalBaker = new Baker(normalCanvas, BakeMode.Normal);
	});

	$effect(() => {
		heightBaker?.setRects(editor.document?.rects ?? []);
		normalBaker?.setRects(editor.document?.rects ?? []);
	});

	$effect(() => {
		if (editor.document) {
			const scale = options.common.scale;
			const width = editor.document.width, height = editor.document.height;
			heightBaker?.setSize(width, height, scale);
			normalBaker?.setSize(width, height, scale);
		} else {
			heightBaker?.setSize(0, 0);
			normalBaker?.setSize(0, 0);
		}
	});

	$effect(() => {
		heightBaker?.setOptions(options.bake);
		normalBaker?.setOptions(options.bake);
	});

	async function bake() {
		if (!editor.document)
			return;

		if (options.height.on) {
			heightBaker.render();
			editor.document.$setMap('height', heightBaker.getData());
		}

		if (options.normals.on) {
			normalBaker.render();
			editor.document.$setMap('normal', normalBaker.getData());

			// TODO: Drive this in a less silly way
			editor.viewport.useDxNormals3d = options.bake.directx;
		}

		editor.document.$commitActions();
	}

	function canSave() {
		if (!editor.document)
			return false;
		if (!options.normals.on && !options.height.on)
			return false;
		if (options.normals.on && !editor.document.maps.normal)
			return false;
		if (options.height.on && !editor.document.maps.height)
			return false;
		return true;
	}

	async function save() {
		if (!editor.document) return;
		const rootName = setFileExt(editor.document.name, '')
		const files: File[] = [];

		if (options.normals.on)
			files.push(new File([await normalBaker.toBlob()], rootName + '_normals.png'));
		if (options.height.on)
			files.push(new File([await heightBaker.toBlob()], rootName + '_height.png'));

		download(files, rootName + '_bake.zip');
	}
</script>

<MenuItem text="Bake" side="left" width={'18em'}>
	<b>Bake</b>
	<PickerMultiple
		options={[
			opt('height', options.height),
			opt('normals', options.normals),
			// opt('curvature', options.curvature),
		]}
	></PickerMultiple>

	<Button onclick={bake}>Bake</Button>
	<Button onclick={save} disabled={!canSave()}>Save</Button>


	<div class={Styles.Group} class:disabled={!options.height.on && !options.normals.on}>
		<b>Options</b>
		<label class={Styles.Row} title="The bake resolution as a multiple of the document size">
			<span>Scale</span>
			<Picker bind:index={scaleGetSet.value} options={['.25x', '.5x', '1x', '2x', '4x']}></Picker>
		</label>
		<label class={Styles.Row} title="The size of the rect rounded edge">
			<span>Radius</span>
			<Numeric bind:value={options.bake.radius} min="0" max="256" step="8"></Numeric>
		</label>
		<label class={Styles.Row} title="The depth of the rect bevel">
			<span>Bevel</span>
			<Numeric bind:value={options.bake.bevel} min="0" max="256" step="8"></Numeric>
		</label>
		<label class={Styles.Row} title="The curvature of the bevel">
			<span>Exponent</span>
			<Numeric bind:value={options.bake.expo} min="0.1" max="4.0" step="0.1"></Numeric>
		</label>
		<label class={Styles.Row} title="Whether to extend the normals of rounded borders.">
			<span>Extend Edges</span>
			<Checkbox bind:checked={options.bake.extendEdges}></Checkbox>
		</label>
		<label class={Styles.Row} title="Whether to bake DirectX-format normals">
			<span>DirectX Format</span>
			<Checkbox bind:checked={options.bake.directx}></Checkbox>
		</label>
		<!-- <label>
			<span>DirectX</span>
			<Checkbox bind:checked={options.normals.dx}></Checkbox>
		</label> -->
	</div>

	<div class={Styles.Group}>
		<b>Preview</b>
		<div class="preview">
			<canvas bind:this={heightCanvas} width="256" height="256"></canvas>
			<canvas bind:this={normalCanvas} width="256" height="256"></canvas>
		</div>
	</div>
</MenuItem>

<style>

div.preview {
	display: flex;
	gap: 0.5em;

	canvas {
			max-width: 100%;
			width: 100%;
			aspect-ratio: 1 / 1;
			object-fit: contain;
			background-color: var(--bg);
			border-radius: var(--radius-sm);
		}
	}
</style>
