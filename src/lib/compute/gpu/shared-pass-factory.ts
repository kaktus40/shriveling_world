/** Small factory used to create backend-specific pass descriptors. */
export function createSharedPassFactory<TPass>(createPass: (name: string) => TPass) {
	return {
		createPass,
		createPasses(names: readonly string[]): readonly TPass[] {
			return names.map((name) => createPass(name));
		},
	};
}

