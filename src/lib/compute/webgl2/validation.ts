/** Reports whether the WebGL2 path is available in the current environment. */
export function canUseWebGl2Backend(): boolean {
	return typeof document !== 'undefined';
}

