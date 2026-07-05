import { computeTpaysCpu, type TpaysCpuInput } from '../../domain/precompute/cpu/country-ray-cast';

export type { TpaysCpuInput };

export function runCpuTpaysStage(input: TpaysCpuInput): Float32Array {
	return computeTpaysCpu(input);
}
