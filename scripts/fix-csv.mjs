import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

const sourcePath = resolve(process.cwd(), 'datasets', 'synthetic-200', 'cities.csv');
const targetPath = resolve(process.cwd(), 'datasets', 'synthetic-200', 'cities_sup_200.csv');

const sourceContent = readFileSync(sourcePath, 'utf8');
const sourceLines = sourceContent.trim().split('\n');

const header = 'cityCode,index,countryCode,countryName,cityName,latitude,longitude,radius,yearMotorway,yearHST,Index,pop1950,pop1955,pop1960,pop1965,pop1970,pop1975,pop1980,pop1985,pop1990,pop1995,pop2000,pop2005,pop2010,pop2015,pop2020,pop2025,pop2030,nbOri,nbDes';

const targetLines = [header];

for (let i = 1; i < sourceLines.length; i++) {
	const line = sourceLines[i];
	const parts = line.split(',');
	const cityCode = parts[0];
	const cityName = parts[1].replace(/"/g, '');
	const latitude = parts[2];
	const longitude = parts[3];
	const country = parts[5].replace(/"/g, '');
	const index = i + 1;
	const countryCode = 'C' + country.replace('Country', '');
	
	const cityRow = `${cityCode},${index},${countryCode},${country},${cityName},${latitude},${longitude},NA,NA,NA,${index},100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,NA,NA`;
	targetLines.push(cityRow);
}

writeFileSync(targetPath, targetLines.join('\n'), 'utf8');
console.log(`Generated ${targetLines.length - 1} city records in ${targetPath}`);