import { describe, expect, it } from 'vitest';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	verifyWebGl2ShaderSource,
} from '$lib/compute/webgl2/pass-utils';

describe('WebGL2 shader helpers', () => {
	it('prefixes one canonical version directive and keeps fragment order', () => {
		const source = composeWebGl2ShaderSourceWithVersion(
			'precision highp float;\nvec3 first() { return vec3(1.0); }\n',
			'#version 300 es\nprecision highp int;\nvec3 second() { return vec3(2.0); }\n',
		);

		expect(source.startsWith('#version 300 es')).toBe(true);
		expect(source).toContain('vec3 first()');
		expect(source).toContain('vec3 second()');
		expect(source.indexOf('vec3 first()')).toBeLessThan(source.indexOf('vec3 second()'));
		expect(source.match(/#version\s+300\s+es/gi)).toHaveLength(1);
	});

	it('rejects sources without the canonical version directive at the top', () => {
		expect(() => verifyWebGl2ShaderSource('precision highp float;\n')).toThrow(
			/WebGL2 shader source must start with #version 300 es/,
		);
	});

	it('places fragment precision before shared projection code', () => {
		const source = composeWebGl2FragmentShaderSource(
			'float helper() { return 1.0; }\n',
		);

		expect(source.indexOf('precision highp float;')).toBeLessThan(source.indexOf('float helper()'));
	});
});
