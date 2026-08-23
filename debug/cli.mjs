#!/usr/bin/env node
/**
 * debug/cli.mjs — send a command to the debug browser page and print the result.
 *
 * Usage:
 *   node debug/cli.mjs <action> ['<json-args>']
 *   node debug/cli.mjs close      # close page + shut server down
 *   node debug/cli.mjs shutdown   # shut server down only
 *
 * Browser console logs are streamed to stderr while waiting for the response.
 */
import WebSocket from 'ws';

const WS_PORT = Number(process.env.DEBUG_WS_PORT || 9223);
const action = process.argv[2];
if (!action) {
	console.error('Usage: node debug/cli.mjs <action> [jsonArgs]');
	console.error('Actions: echo, open-app, close-app, reload-page, get-state, dispose,');
	console.error('        init-engine, load-dataset, prepare-context, run-cones, close, shutdown, listen');
	process.exit(1);
}
let args = {};
if (process.argv[3]) {
	try {
		args = JSON.parse(process.argv[3]);
	} catch (e) {
		console.error(`Invalid JSON args: ${e.message}`);
		process.exit(1);
	}
}

const id = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const ws = new WebSocket(`ws://localhost:${WS_PORT}?role=cli`);
const CMD_TIMEOUT_MS = Number(process.env.DEBUG_CMD_TIMEOUT_MS || 300_000);
const LISTEN_MODE = action === 'listen';

function fail(message) {
	console.error(message);
	try { ws.close(); } catch { /* ignore */ }
	process.exit(1);
}

ws.on('open', () => {
	if (LISTEN_MODE) {
		console.error(`[listen] streaming browser logs — Ctrl+C to stop.`);
		return;
	}
	if (action === 'close') {
		// Ask the page to navigate away first (releases GPU resources), then stop the server.
		ws.send(JSON.stringify({ type: 'cli-command', id: '__close__', action: 'close', args: {} }));
	} else if (action === 'shutdown') {
		ws.send(JSON.stringify({ type: 'cli-shutdown' }));
		setTimeout(() => process.exit(0), 300);
	} else {
		ws.send(JSON.stringify({ type: 'cli-command', id, action, args }));
	}
});

ws.on('message', (raw) => {
	let msg;
	try {
		msg = JSON.parse(String(raw));
	} catch {
		return;
	}
	if (msg.type === 'browser-log') {
		console.error('[browser]  ', msg.text ?? JSON.stringify(msg.entry));
		return;
	}
	if (LISTEN_MODE || msg.type !== 'cli-response') return;

	const isCloseAck = action === 'close' && msg.id === '__close__';
	if (!isCloseAck && msg.id !== id) return;

	clearTimeout(guard);
	if (msg.ok) {
		console.log(JSON.stringify(msg.result ?? msg.data ?? { ok: true }, null, 2));
	} else {
		console.error(`Error: ${msg.error}`);
	}

	if (isCloseAck) {
		// Page acknowledged close; now tell the server to shut down.
		ws.send(JSON.stringify({ type: 'cli-shutdown' }));
		setTimeout(() => process.exit(msg.ok ? 0 : 1), 500);
	} else {
		ws.close();
		process.exit(msg.ok ? 0 : 1);
	}
});

// Hard cap so a lost response never hangs the shell forever.
const guard = LISTEN_MODE
	? null
	: setTimeout(() => fail(`Timed out waiting for browser response (${CMD_TIMEOUT_MS / 1000}s)`), CMD_TIMEOUT_MS);

ws.on('error', (e) => fail(`Connection error: ${e.message}\nIs the debug server running? (npm run debug:start)`));
