#!/usr/bin/env node
/**
 * debug/server.mjs — Debug harness server.
 *
 * HTTP  (9222): serves the standalone debug page, the IIFE pipeline bundle,
 *               dataset files, and a /health endpoint.
 * WS    (9223): role-based routing between CLI clients and the browser page.
 *
 * Session security: each server start generates a SESSION_ID that is injected
 * into the page HTML; browser WebSocket connections must present it (?sid=).
 * Stale tabs from previous sessions are rejected with close code 4002.
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, appendFileSync } from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { resolve, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const PORT = Number(process.env.DEBUG_PORT || 9222);
const WS_PORT = Number(process.env.DEBUG_WS_PORT || 9223);
const PAGE_PATH = resolve(__dirname, 'page.html');
const DIST_DIR = resolve(__dirname, 'dist');
const DATASETS_DIR = resolve(ROOT_DIR, 'static', 'datasets');

const MIME_TYPES = {
	'.js': 'application/javascript',
	'.mjs': 'application/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.map': 'application/json',
};

let browserClient = null;
const cliClients = new Set();
const pendingResponses = new Map();

const SESSION_ID = `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
console.log(`[server] session: ${SESSION_ID}`);

// Persist every browser console line so late/async errors survive CLI exits.
const LOGS_DIR = resolve(__dirname, 'logs');
mkdirSync(LOGS_DIR, { recursive: true });
const LOG_FILE = join(LOGS_DIR, `console-${SESSION_ID}.log`);
appendFileSync(LOG_FILE, `=== session ${SESSION_ID} started ${new Date().toISOString()} ===\n`);
console.log(`[server] console log: ${LOG_FILE}`);

const CMD_TIMEOUT_MS = Number(process.env.DEBUG_CMD_TIMEOUT_MS || 300_000);

function persistLog(level, text) {
	appendFileSync(LOG_FILE, `${new Date().toISOString()} [${level}] ${text}\n`);
}

function shutdown() {
	console.log('[server] shutting down...');
	try { wss.close(); } catch { /* ignore */ }
	try { httpServer.close(); } catch { /* ignore */ }
	for (const ws of [browserClient, ...cliClients]) {
		try { ws?.close(); } catch { /* ignore */ }
	}
	process.exit(0);
}

// ── HTTP server ──────────────────────────────────────────────────────────
const httpServer = createServer((req, res) => {
	const url = req.url?.split('?')[0] || '/';

	if (url === '/' || url === '/index.html') {
		const html = readFileSync(PAGE_PATH, 'utf-8').replace('%%SESSION_ID%%', SESSION_ID);
		res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
		res.end(html);
	} else if (url === '/health') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
		res.end(JSON.stringify({ ok: true, browser: !!browserClient, cliCount: cliClients.size, session: SESSION_ID }));
	} else if (url.startsWith('/dist/')) {
		const filePath = resolve(DIST_DIR, url.slice(6));
		if (filePath.startsWith(DIST_DIR) && existsSync(filePath) && statSync(filePath).isFile()) {
			const mime = MIME_TYPES[extname(filePath)] || 'application/octet-stream';
			res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
			res.end(readFileSync(filePath));
		} else {
			res.writeHead(404);
			res.end('Not found');
		}
	} else if (url.startsWith('/datasets/')) {
		const filePath = resolve(DATASETS_DIR, decodeURIComponent(url.slice(10)));
		if (filePath.startsWith(DATASETS_DIR) && existsSync(filePath) && statSync(filePath).isFile()) {
			const ext = extname(filePath);
			const mime = MIME_TYPES[ext] || 'application/octet-stream';
			res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
			res.end(readFileSync(filePath));
		} else {
			res.writeHead(404);
			res.end('Not found');
		}
	} else {
		res.writeHead(404);
		res.end('Not found');
	}
});

httpServer.listen(PORT, () => console.log(`[server] HTTP  http://localhost:${PORT}`));

// ── WebSocket server ─────────────────────────────────────────────────────
const wss = new WebSocketServer({ port: WS_PORT });

wss.on('connection', (ws, req) => {
	const url = new URL(req.url, `http://localhost:${WS_PORT}`);
	const role = url.searchParams.get('role') || 'unknown';

	if (role === 'browser') {
		const sessionId = url.searchParams.get('sid') || '';
		if (sessionId !== SESSION_ID) {
			console.log(`[server] rejected stale browser (sid=${sessionId})`);
			ws.close(4002, 'Stale session');
			return;
		}
		if (browserClient && browserClient.readyState === WebSocket.OPEN) {
			console.log('[server] replacing existing browser client');
			browserClient.close();
		}
		browserClient = ws;
		console.log('[server] browser client connected');

		ws.on('message', (raw) => {
			try {
				const msg = JSON.parse(String(raw));
				if (msg.type === 'cli-response') {
					const pending = pendingResponses.get(msg.id);
					if (pending) {
						pendingResponses.delete(msg.id);
						pending.resolve(msg);
					}
				} else if (msg.type === 'browser-log') {
					persistLog(msg.level ?? 'log', msg.text ?? JSON.stringify(msg.entry ?? ''));
					for (const cli of cliClients) {
						if (cli.readyState === WebSocket.OPEN) {
							cli.send(JSON.stringify(msg));
						}
					}
				}
			} catch (e) {
				console.error('[server] bad message from browser:', e.message);
			}
		});

		ws.on('close', () => {
			if (browserClient === ws) browserClient = null;
			console.log('[server] browser client disconnected');
		});

		ws.on('error', () => { /* handled by close */ });

	} else if (role === 'cli') {
		cliClients.add(ws);
		console.log(`[server] CLI client connected (${cliClients.size} total)`);

		ws.on('message', (raw) => {
			try {
				const msg = JSON.parse(String(raw));
				if (msg.type === 'cli-shutdown') {
					shutdown();
				} else if (msg.type === 'cli-command') {
					forwardToBrowser(msg);
				}
			} catch (e) {
				console.error('[server] bad message from CLI:', e.message);
			}
		});

		ws.on('close', () => {
			cliClients.delete(ws);
			console.log(`[server] CLI client disconnected (${cliClients.size} remaining)`);
		});

		ws.on('error', () => { /* handled by close */ });

	} else {
		console.log(`[server] rejected connection with role="${role}"`);
		ws.close(4001, 'Unknown role. Use ?role=browser or ?role=cli');
	}
});

wss.on('listening', () => console.log(`[server] WS    ws://localhost:${WS_PORT}`));
wss.on('error', (e) => {
	console.error(`[server] WS error: ${e.message}`);
	shutdown();
});
console.log('[server] ready');

function forwardToBrowser(msg) {
	if (!browserClient || browserClient.readyState !== WebSocket.OPEN) {
		for (const cli of cliClients) {
			if (cli.readyState === WebSocket.OPEN) {
				cli.send(JSON.stringify({ type: 'cli-response', id: msg.id, ok: false, error: 'Browser client not connected' }));
			}
		}
		return;
	}

	const timeout = setTimeout(() => {
		pendingResponses.delete(msg.id);
		for (const cli of cliClients) {
			if (cli.readyState === WebSocket.OPEN) {
				cli.send(JSON.stringify({ type: 'cli-response', id: msg.id, ok: false, error: `Command timed out (${CMD_TIMEOUT_MS / 1000}s)` }));
			}
		}
	}, CMD_TIMEOUT_MS);

	pendingResponses.set(msg.id, {
		resolve: (resp) => {
			clearTimeout(timeout);
			for (const cli of cliClients) {
				if (cli.readyState === WebSocket.OPEN) {
					cli.send(JSON.stringify(resp));
				}
			}
		},
	});

	browserClient.send(JSON.stringify({ type: 'run-command', id: msg.id, action: msg.action, args: msg.args }));
}
