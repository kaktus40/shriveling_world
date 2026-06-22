import type { CurveGeometryDispatchInput, CurveGeometryDispatchResources, GpuBufferUsageFlags } from '../../buffers';
import { createComputeGpuBufferContract } from '../../../gpu';
import {
	packProjectionSettingsUniformBlock,
	packProjectionTransitionUniformBlock,
	packProjectionUniformBlock,
} from '../../../shared/projection-uniforms';

/** Creates the GPU allocations required by the final curve WGSL pass. */
export function createCurveGeometryDispatchResources(
        device: GPUDevice,
        usage: GpuBufferUsageFlags,
        input: CurveGeometryDispatchInput,
): CurveGeometryDispatchResources {
        const controlPointsBuffer = device.createBuffer({
                size: input.curveControlPointsEcef.byteLength,
                usage: usage.STORAGE | usage.COPY_DST,
        });
        const thetaBuffer = device.createBuffer({
                size: input.curveThetaRadians.byteLength,
                usage: usage.STORAGE | usage.COPY_DST,
        });
        const speedRatioBuffer = device.createBuffer({
                size: input.curveSpeedRatio.byteLength,
                usage: usage.STORAGE | usage.COPY_DST,
        });
        const curveIdsBuffer = device.createBuffer({
                size: input.curveIds.byteLength,
                usage: usage.STORAGE | usage.COPY_DST,
        });
        
        // Single Uniform Buffer matching CurveGeometryUniforms WGSL struct
        const uniformBuffer = device.createBuffer({
                size: 64, // 4 * vec4<f32> = 64 bytes
                usage: usage.UNIFORM | usage.COPY_DST,
        });
        const projectionBuffer = device.createBuffer({
                size: 16,
                usage: usage.UNIFORM | usage.COPY_DST,
        });
        const projectionSettingsBuffer = device.createBuffer({
                size: 32,
                usage: usage.UNIFORM | usage.COPY_DST,
        });
        
        const outputBuffer = device.createBuffer({
                size: Math.max(input.curveCount * (input.pointsPerCurve + 1), 1) * 4 * Float32Array.BYTES_PER_ELEMENT,
                usage: usage.STORAGE | usage.COPY_SRC,
        });

        device.queue.writeBuffer(controlPointsBuffer, 0, input.curveControlPointsEcef);
        device.queue.writeBuffer(thetaBuffer, 0, input.curveThetaRadians);
        device.queue.writeBuffer(speedRatioBuffer, 0, input.curveSpeedRatio);
        device.queue.writeBuffer(curveIdsBuffer, 0, input.curveIds);
        
        // Fill uniform buffer
        const uniformData = packProjectionUniformBlock(
                [input.earthRadiusMeters, input.pointsPerCurve, curvePositionToCode(input.curvePosition), input.coefficient ?? 1],
                {
                        projectionInit: input.projectionInit,
                        projectionEnd: input.projectionEnd,
                        projectionPercent: input.projectionPercent,
                        globeRadius: input.globeRadius,
                },
                {
                        projectionReferenceLongitudeRadians: input.projectionReferenceLongitudeRadians,
                        projectionReferenceLatitudeRadians: input.projectionReferenceLatitudeRadians,
                        projectionReferenceHeightMeters: input.projectionReferenceHeightMeters,
                        projectionStandardParallel1Radians: input.projectionStandardParallel1Radians,
                        projectionStandardParallel2Radians: input.projectionStandardParallel2Radians,
                        projectionZCoefficient: input.projectionZCoefficient,
                },
        );
        device.queue.writeBuffer(uniformBuffer, 0, uniformData);
        device.queue.writeBuffer(
                projectionBuffer,
                0,
                packProjectionTransitionUniformBlock({
                        projectionInit: input.projectionInit,
                        projectionEnd: input.projectionEnd,
                        projectionPercent: input.projectionPercent,
                        globeRadius: input.globeRadius,
                }),
        );
        device.queue.writeBuffer(
                projectionSettingsBuffer,
                0,
                packProjectionSettingsUniformBlock({
                        projectionReferenceLongitudeRadians: input.projectionReferenceLongitudeRadians,
                        projectionReferenceLatitudeRadians: input.projectionReferenceLatitudeRadians,
                        projectionReferenceHeightMeters: input.projectionReferenceHeightMeters,
                        projectionStandardParallel1Radians: input.projectionStandardParallel1Radians,
                        projectionStandardParallel2Radians: input.projectionStandardParallel2Radians,
                        projectionZCoefficient: input.projectionZCoefficient,
                }),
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
                        contract: createComputeGpuBufferContract('curveGeometryUniforms', 4, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
                                notes: ['[values: 4f32], [projection: 4f32], [proj_settings_a: 4f32], [proj_settings_b: 4f32]'],
                        }),
                },
                projection: {
                        buffer: projectionBuffer,
                        contract: createComputeGpuBufferContract('curveGeometryProjection', 1, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                                notes: ['[projectionInit, projectionEnd, projectionPercent, globeRadius]'],
                        }),
                },
                projectionSettings: {
                        buffer: projectionSettingsBuffer,
                        contract: createComputeGpuBufferContract('curveGeometryProjectionSettings', 2, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                                notes: ['[referenceLongitude, referenceLatitude, referenceHeight, standardParallel1, standardParallel2, zCoefficient, unused, unused]'],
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
