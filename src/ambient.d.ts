/// <reference types="@sveltejs/kit" />

declare global {
	interface Window {
		__appFluidityRebuild?: unknown;
	}
}

declare module '*?raw' {
	const content: string;
	export default content;
}

export {};
