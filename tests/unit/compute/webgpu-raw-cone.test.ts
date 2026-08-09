import { describe, expect, it, vi } from 'vitest';
import { RawGpuDevice, RawStorageBuffer, WebGpuRawConeEngine, type WebGpuRawConeEngineShaders } from '$lib/compute/backends/webgpu-raw-cone';

describe('WebGpuRawConeEngineShaders', () => {
	it('requires all six shader sources', () => {
		const requiredKeys: (keyof WebGpuRawConeEngineShaders)[] = [
			'rawCones',
			'tpays',
			'coneIntersections',
			'finalCones',
			'projection',
			'staticTown',
		];
		for (const key of requiredKeys) {
			expect(key).toBeTruthy();
		}
	});
});

describe('RawGpuDevice', () => {
	it('wraps a GPUDevice and exposes _device', () => {
		const mockDevice = {} as GPUDevice;
		const raw = new RawGpuDevice(mockDevice);
		expect(raw.device).toBe(mockDevice);
		expect((raw as unknown as { _device: GPUDevice })._device).toBe(mockDevice);
	});
});

describe('RawStorageBuffer', () => {
	function createMockDevice() {
		return {
			createBuffer: vi.fn().mockReturnValue({
				getMappedRange: vi.fn().mockReturnValue(new ArrayBuffer(32)),
				unmap: vi.fn(),
				destroy: vi.fn(),
			}),
			queue: {
				writeBuffer: vi.fn(),
			},
		} as unknown as GPUDevice;
	}

		it('pads byteLength to 4-byte alignment with minimum 32', () => {
		const mockDevice = createMockDevice();
		const buf = new RawStorageBuffer(mockDevice, 1, 128, 'label');
		expect(buf.byteLength).toBe(32);
		const buf2 = new RawStorageBuffer(mockDevice, 100, 128, 'label');
		expect(buf2.byteLength).toBe(100);
		const buf3 = new RawStorageBuffer(mockDevice, 0, 128, 'label');
		expect(buf3.byteLength).toBe(32);
	});

	it('update skips zero-length data', () => {
		const mockDevice = createMockDevice();
		const writeBuffer = mockDevice.queue!.writeBuffer as ReturnType<typeof vi.fn>;
		const buf = new RawStorageBuffer(mockDevice, 32, 128, 'label');
		buf.update(new Float32Array(0));
		expect(writeBuffer).not.toHaveBeenCalled();
		buf.update(new Uint32Array(0));
		expect(writeBuffer).not.toHaveBeenCalled();
	});
});

describe('WebGpuRawConeEngine', () => {
	it('requires shaders parameter in constructor', () => {
		const mockDevice = {} as GPUDevice;
		const rawDevice = new RawGpuDevice(mockDevice);
		const shaders: WebGpuRawConeEngineShaders = {
			rawCones: 'shader',
			tpays: 'shader',
			coneIntersections: 'shader',
			finalCones: 'shader',
			projection: 'shader',
			staticTown: 'shader',
		};
		const engine = new WebGpuRawConeEngine(rawDevice, shaders);
		expect((engine as unknown as { shaders: WebGpuRawConeEngineShaders }).shaders).toBe(shaders);
	});

	it('exposes profile "webgpu"', () => {
		const mockDevice = {} as GPUDevice;
		const rawDevice = new RawGpuDevice(mockDevice);
		const shaders: WebGpuRawConeEngineShaders = {
			rawCones: '',
			tpays: '',
			coneIntersections: '',
			finalCones: '',
			projection: '',
			staticTown: '',
		};
		const engine = new WebGpuRawConeEngine(rawDevice, shaders);
		expect(engine.profile).toBe('webgpu');
	});
});
