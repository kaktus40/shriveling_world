import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DATA_ROOT = resolve(process.cwd(), 'static', 'synthetic-dataset');
mkdirSync(DATA_ROOT, { recursive: true });

// Configuration pour 500 villes (debug page expects this)
const CITY_COUNT = 500;
const YEARS = [2000, 2004, 2008];
const COUNTRY_COUNT = 4;

// Configuration des modes de transport selon le contrat scientifique
const TRANSPORT_MODES = [
	{ code: 1, name: 'Road', terrestrial: true, speedKph: 60 },
	{ code: 2, name: 'Rail', terrestrial: true, speedKph: 120 },
	{ code: 3, name: 'Air', terrestrial: false, speedKph: 800 },
	{ code: 4, name: 'Sea', terrestrial: false, speedKph: 40 },
];

// Génération de villes aléatoires sur une sphère
function generateCities(count) {
	const cities = [];
	for (let i = 0; i < count; i++) {
		const phi = Math.acos(2 * Math.random() - 1);
		const theta = Math.random() * 2 * Math.PI;

		const latitude = (phi * 180) / Math.PI - 90;
		const longitude = (theta * 180) / Math.PI;

		const radius = Math.random() * 50 + 10;

		cities.push({
			cityCode: i,
			cityName: `City ${i}`,
			latitude,
			longitude,
			radius,
		});
	}
	return cities;
}

function generateCountries(cities, countryCount) {
	const geojson = {
		type: 'FeatureCollection',
		features: [],
	};

	const citiesByCountry = new Map();
	for (let i = 0; i < countryCount; i++) {
		citiesByCountry.set(i, []);
	}

	cities.forEach((city, index) => {
		const countryIndex = index % countryCount;
		citiesByCountry.get(countryIndex)?.push(city);
	});

	for (let i = 0; i < countryCount; i++) {
		const countryCities = citiesByCountry.get(i) || [];
		if (countryCities.length === 0) continue;

		const centerLat = countryCities.reduce((sum, c) => sum + c.latitude, 0) / countryCities.length;
		const centerLon = countryCities.reduce((sum, c) => sum + c.longitude, 0) / countryCities.length;

		const maxDist = Math.max(
			...countryCities.map((c) => {
				const dLat = (c.latitude - centerLat) * (Math.PI / 180);
				const dLon = (c.longitude - centerLon) * (Math.PI / 180);
				return Math.sqrt(dLat * dLat + dLon * dLon);
			}),
		) * 1.2;

		const coordinates = [];
		for (let j = 0; j <= 12; j++) {
			const angle = (j / 12) * 2 * Math.PI;
			const lat = centerLat + maxDist * Math.cos(angle) * (180 / Math.PI);
			const lon = centerLon + maxDist * Math.sin(angle) * (180 / Math.PI);
			coordinates.push([lon, lat]);
		}

		geojson.features.push({
			type: 'Feature',
			properties: {
				name: `Country${i}`,
				ADMIN: `Country${i}`,
			},
			geometry: {
				type: 'Polygon',
				coordinates: [coordinates],
			},
		});
	}

	return geojson;
}

function generateTransportNetwork(cities) {
	const edges = [];
	const edgeProbability = 0.15;

	for (let i = 0; i < cities.length; i++) {
		for (let j = i + 1; j < cities.length; j++) {
			if (Math.random() < edgeProbability) {
				const distance = Math.sqrt(
					Math.pow(cities[j].latitude - cities[i].latitude, 2) +
						Math.pow(cities[j].longitude - cities[i].longitude, 2),
				);

				const probability = Math.max(0.1, 1 - distance / 50);
				if (Math.random() < probability) {
					const transportMode = TRANSPORT_MODES[Math.floor(Math.random() * TRANSPORT_MODES.length)];
					edges.push({
						transportModeCode: transportMode.code,
						cityCodeOri: cities[i].cityCode,
						cityCodeDes: cities[j].cityCode,
					});
				}
			}
		}
	}

	return edges;
}

function generateTransportModes() {
	const header = 'code,name,terrestrial\n';
	const rows = TRANSPORT_MODES.map((mode) => {
		const terrestrial = mode.terrestrial ? 'true' : 'false';
		return `${mode.code},${mode.name},${terrestrial}`;
	});
	return header + rows.join('\n');
}

function generateTransportModeSpeeds() {
	const header = 'transportModeCode,year,speedKPH\n';
	const rows = [];
	for (const mode of TRANSPORT_MODES) {
		for (const year of YEARS) {
			const speed = mode.speedKph;
			rows.push(`${mode.code},${year},${speed}`);
		}
	}
	return header + rows.join('\n');
}

function generatePopulation(cities) {
	const header = 'cityCode,population\n';
	const rows = cities.map((city) => `${city.cityCode},${Math.floor(Math.random() * 1_000_000) + 50_000}`);
	return header + rows.join('\n');
}

function generateTransportNetworkCsv(edges) {
	const header = 'transportModeCode,cityCodeOri,cityCodeDes\n';
	const rows = edges.map((e) => `${e.transportModeCode},${e.cityCodeOri},${e.cityCodeDes}`);
	return header + rows.join('\n');
}

// Génération principale
console.log(`Generating synthetic dataset with ${CITY_COUNT} cities...`);

const cities = generateCities(CITY_COUNT);
const countries = generateCountries(cities, COUNTRY_COUNT);
const transportNetwork = generateTransportNetwork(cities);

writeFileSync(
	resolve(DATA_ROOT, 'cities.csv'),
	'cityCode,cityName,latitude,longitude,radius\n' +
		cities.map((c) => `${c.cityCode},${c.cityName},${c.latitude},${c.longitude},${c.radius}`).join('\n'),
	'utf-8',
);

writeFileSync(resolve(DATA_ROOT, 'countries.geojson'), JSON.stringify(countries, null, 2), 'utf-8');

writeFileSync(resolve(DATA_ROOT, 'transport_modes.csv'), generateTransportModes(), 'utf-8');
writeFileSync(resolve(DATA_ROOT, 'transport_mode_speed.csv'), generateTransportModeSpeeds(), 'utf-8');
writeFileSync(resolve(DATA_ROOT, 'transport_network.csv'), generateTransportNetworkCsv(transportNetwork), 'utf-8');
writeFileSync(resolve(DATA_ROOT, 'populations.csv'), generatePopulation(cities), 'utf-8');

console.log('✓ Generated cities');
console.log('✓ Generated transport network');
console.log('✓ Generated countries');
console.log(`✓ Generated ${transportNetwork.length} transport edges`);
console.log(`✓ Generated ${COUNTRY_COUNT} countries`);
console.log('✓ Output directory:', DATA_ROOT);
console.log('\nDataset ready for debug page!');