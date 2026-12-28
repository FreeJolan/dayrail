import { readFileSync, writeFileSync } from 'node:fs';
import { refresh, type OutputDataset } from './refresh';

const target = new URL('../../apps/web/src/data/holidays/zh-CN.json', import.meta.url);
const previous: OutputDataset = JSON.parse(readFileSync(target, 'utf8'));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
const next = await refresh(previous, today);
writeFileSync(target, JSON.stringify(next, null, 2) + '\n');
console.log(`[build-holidays] ${next.events.length} events as of ${today}`);
