/** Parsed CSV payload used by the application dataset loaders. */
export interface ParsedCsv {
	readonly headers: readonly string[];
	readonly records: readonly Record<string, string>[];
}

function detectDelimiter(text: string): string {
	const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
	const commaCount = (firstLine.match(/,/g) ?? []).length;
	const semicolonCount = (firstLine.match(/;/g) ?? []).length;
	return semicolonCount > commaCount ? ';' : ',';
}

/** Parses a small or medium CSV payload without external dependencies. */
export function parseCsv(text: string): ParsedCsv {
	const delimiter = detectDelimiter(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;

	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		if (quoted) {
			if (character === '"') {
				if (text[index + 1] === '"') {
					field += '"';
					index += 1;
				} else {
					quoted = false;
				}
			} else {
				field += character;
			}
		} else if (character === '"') {
			quoted = true;
		} else if (character === delimiter) {
			row.push(field);
			field = '';
		} else if (character === '\n') {
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else if (character !== '\r') {
			field += character;
		}
	}

	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}

	const nonEmptyRows = rows.filter((items) => items.some((item) => item !== ''));
	const headers = nonEmptyRows[0] ?? [];
	const records = nonEmptyRows.slice(1).map((items) => {
		const record: Record<string, string> = {};
		headers.forEach((header, columnIndex) => {
			record[header] = items[columnIndex] ?? '';
		});
		return record;
	});

	return { headers, records };
}

/** Converts a textual value to a finite number or `null`. */
export function toFiniteNumber(value: string | null | undefined): number | null {
	if (value === undefined || value === null || value === '' || value === 'NA') {
		return null;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}
