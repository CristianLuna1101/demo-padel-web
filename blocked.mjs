import { NetClient } from '/home/user/demo-padel-web/src/net/NetClient.js';
globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
const n = new NetClient(['http://localhost:3402']);
const t = await n.wake(); await n.connect();
console.log('con fetch bloqueado entra por WebSocket en', t.toFixed(2), 's, abierto', n.open);
const r = await (await import('node:http')).default;
n.close(); process.exit(0);
