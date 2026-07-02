import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import type { BindableBuffer } from './types';
import { createWebGl2Program } from '$lib/compute/webgl2/pass-utils';

export interface WebGl2TfDescriptor {
	readonly name: string;
	readonly vertexSource: string;
	readonly fragmentSource: string;
	readonly varyings: string[];
}

export class WebGl2ComputeBackend {
	readonly profile = 'webgl2' as const;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	getEngine(): AbstractEngine {
		return this.engine;
	}

	getGl(): WebGL2RenderingContext {
		return this.gl;
	}

	createTransformFeedbackBuffer(byteLength: number, _label?: string): WebGLBuffer {
		const buffer = this.gl.createBuffer();
		if (!buffer) {
			throw new Error('WebGL2: failed to create transform feedback buffer');
		}
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buffer);
		this.gl.bufferData(this.gl.ARRAY_BUFFER, byteLength, this.gl.DYNAMIC_DRAW);
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, null);
		return buffer;
	}

	createTransformFeedbackProgram(descriptor: WebGl2TfDescriptor): WebGLProgram {
		return createWebGl2Program(
			this.gl,
			descriptor.vertexSource,
			descriptor.fragmentSource,
			descriptor.varyings,
		);
	}

	asBindable(glBuffer: WebGLBuffer, vertexCount: number): BindableBuffer {
		return {
			kind: 'native',
			dataBuffer: new WebGLDataBuffer(glBuffer) as unknown as DataBuffer,
			vertexCount,
		};
	}
}
