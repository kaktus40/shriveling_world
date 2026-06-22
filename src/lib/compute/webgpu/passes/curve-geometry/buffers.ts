import type { CurveGeometryDispatchInput, CurveGeometryDispatchResources, GpuBufferUsageFlags } from '../../buffers';
import { createAndWriteWebGpuBuffer, createComputeGpuBufferContract, createWebGpuBuffer } from '../../../gpu';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from '../../../shared/projection-uniforms';

/** Creates the GPU allocations required by the final curve WGSL pass. */
export function createCurveGeometryDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: CurveGeometryDispatchInput,
): CurveGeometryDispatchResources {
	const controlPointsBuffer = createAndWriteWebGpuBuffer(device, input.curveControlPointsEcef.byteLength, usage.STORAGE | usage.COPY_DST, input.curveControlPointsEcef);
	const thetaBuffer = createAndWriteWebGpuBuffer(device, input.curveThetaRadians.byteLength, usage.STORAGE | usage.COPY_DST, input.curveThetaRadians);
	const speedRatioBuffer = createAndWriteWebGpuBuffer(device, input.curveSpeedRatio.byteLength, usage.STORAGE | usage.COPY_DST, input.curveSpeedRatio);
	const curveIdsBuffer = createAndWriteWebGpuBuffer(device, input.curveIds.byteLength, usage.STORAGE | usage.COPY_DST, input.curveIds);
	const uniformBuffer = createAndWriteWebGpuBuffer(
		device,
		96,
		usage.UNIFORM | usage.COPY_DST,
		packProjectionDualSettingsUniformBlock(
			[input.earthRadiusMeters, input.pointsPerCurve, curvePositionToCode(input.curvePosition), input.coefficient ?? 1],
			{
				projectionInit: input.projectionInit,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				globeRadius: input.globeRadius,
			},
			{
				start: toProjectionSettingsUniformInput(input.projectionStartSettings),
				end: toProjectionSettingsUniformInput(input.projectionEndSettings),
			},
		),
	);
	const outputBuffer = createWebGpuBuffer(
		device,
		Math.max(input.curveCount * (input.pointsPerCurve + 1), 1) * 4 * Float32Array.BYTES_PER_ELEMENT,
		usage.STORAGE | usage.COPY_SRC,
	);

        return {
                curveControlPointsEcef: {
                        buffer: controlPointsBuffer,
                        contract: createComputeGpuBufferContract('curveControlPointsEcef', input.curveCount, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
                                linearUnit: 'meters',
                                coordinateOrder: 'ecef',
                                notes: ['Packed [A, P, Q, B] control points per curve'],
                        }),
                },
                curveThetaRadians: {
                        buffer: thetaBuffer,
                        contract: createComputeGpuBufferContract('curveThetaRadians', input.curveCount, 'float32', Float32Array.BYTES_PER_ELEMENT, {
                                angularUnit: 'radians',
                                notes: ['Great-circle angular distance per curve'],
                        }),
                },
                curveSpeedRatio: {
                        buffer: speedRatioBuffer,
                        contract: createComputeGpuBufferContract('curveSpeedRatio', input.curveCount, 'float32', Float32Array.BYTES_PER_ELEMENT, {
                                notes: ['Yearly ratio maxSpeed / curveSpeed per curve'],
                        }),
                },
                curveIds: {
                        buffer: curveIdsBuffer,
                        contract: createComputeGpuBufferContract('curveIds', input.curveCount, 'uint32', Uint32Array.BYTES_PER_ELEMENT, {
                                notes: ['Stable curve ids for traceability'],
                        }),
                },
                uniform: {
				buffer: uniformBuffer,
				contract: createComputeGpuBufferContract('curveGeometryUniforms', 4, 'float32', 96, {
						notes: ['[values: 4f32], [projection: 4f32], [startSettings: 8f32], [endSettings: 8f32]'],
				}),
                },
                curveVertexPositions: {
                        buffer: outputBuffer,
                        contract: createComputeGpuBufferContract('curveVertexPositions', input.curveCount * (input.pointsPerCurve + 1), 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                                linearUnit: 'meters',
                                coordinateOrder: 'ecef',
                                notes: ['Final curve geometry in display projection space'],
                        }),
                },
        };
}

function curvePositionToCode(position: CurveGeometryDispatchInput['curvePosition']): number {
        switch (position) {
                case 'above': return 0;
                case 'below': return 1;
                case 'below-when-possible': return 2;
                case 'stick-to-cone': return 3;
        }
}
