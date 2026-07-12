import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

const sourcePath = resolve(process.cwd(), 'datasets', 'synthetic-200', 'transport_network.csv');
const targetPath = resolve(process.cwd(), 'datasets', 'synthetic-200', 'transport_network_v16.csv');

const sourceContent = readFileSync(sourcePath, 'utf8');
const sourceLines = sourceContent.trim().split('\n');

const header = 'eYearBegin,eYearEnd,cityCodeOri,nameOri,cityCodeDes,nameDes,transportModeCode,length,notes';

const targetLines = [header];

for (let i = 1; i < sourceLines.length; i++) {
	const line = sourceLines[i];
	const parts = line.split(',');
	const origin = parts[0];
	const destination = parts[1];
	const mode = parts[2];
	
	const networkRow = `1977,2004,${origin},City${origin.replace('C', '')},${destination},City${destination.replace('C', '')},${mode},1000,Generated`;
	targetLines.push(networkRow);
}

writeFileSync(targetPath, targetLines.join('\n'), 'utf8');
console.log(`Generated ${targetLines.length - 1} network edges in ${targetPath}`);