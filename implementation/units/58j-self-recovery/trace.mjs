// Evidence for spec.md A.10 and A.11: rough versions of the readiness rules, run on the ticket set of
// 58i's rehearsal as its script generates it. Not product code. Reads only.
//   node trace.mjs <a checkout of unit/58i-build>
import { join, resolve } from 'node:path';
const root = process.argv[2];
if (!root) throw new Error('usage: node trace.mjs <a checkout of unit/58i-build>');
const D = `${join(resolve(root), 'test/probes/rehearsal58i')}/`;
const {ticketDoc,seedFiles}=await import(D+'docs.mjs'); const {TICKETS}=await import(D+'tickets.mjs');
const files=seedFiles(); const adr={}; for(const [p,t] of Object.entries(files)){const m=/ADR-\d{4}/.exec(t.slice(0,200)); if(/decisions\//.test(p)&&m) adr[m[0]]=/^# (.+)$/m.exec(t)?.[1]}
const T=Object.fromEntries(TICKETS.map(t=>{const x=ticketDoc(t[0]);const list=k=>(new RegExp(`^${k}: \\[(.*)\\]`,'m').exec(x)?.[1]??'').split(', ').filter(Boolean);
 return [t[0],{text:x.replace(/## References[\s\S]*?(?=## Notes)/,''),after:list('after'),files:list('files_likely').map(s=>s.replace(/"/g,'')),gov:list('governed_by')}]}));
const up=k=>{const s=new Set();const w=a=>{for(const b of T[a].after)if(!s.has(b)){s.add(b);w(b)}};w(k);return s};
const K=Object.keys(T);
console.log('rule 4: one file, no order'); for(let i=0;i<K.length;i++)for(let j=i+1;j<K.length;j++){const s=T[K[i]].files.filter(f=>T[K[j]].files.includes(f));if(s.length&&!up(K[i]).has(K[j])&&!up(K[j]).has(K[i]))console.log(' ',K[i],K[j],s.join(' '))}
console.log('rule 3: a part another ticket makes, not in the after chain'); const parts={};for(const k of K)for(const f of T[k].files){const b=f.split('/').pop().replace(/\.\w+$/,'');if(/^[A-Z][a-z]+[A-Z]/.test(b))(parts[b]??=[]).push(k)}
for(const k of K){const txt=T[k].text+' '+T[k].gov.map(a=>adr[a]).join(' ');for(const [b,ow] of Object.entries(parts))if(!ow.includes(k)&&new RegExp(`\\b${b}\\b`).test(txt)&&!ow.some(o=>up(k).has(o)))console.log(' ',k,b,'made by',ow.join(','))}
console.log('rule 1: a screen criterion, no route or link'); for(const k of K){if(/Evidence: screen/.test(T[k].text)&&!/`\/[a-z]/.test(T[k].text)&&!/\blink|menu item|tab\b/.test(T[k].text))console.log(' ',k)}
console.log('not used (too many false alarms): limited access, no permission name'); for(const k of K){const t=T[k].text;if(/\b(403|[Aa]n admin|[Aa]dmins|owner)\b/.test(t.split('## Acceptance')[0]+t)&&!/\b(tasks|teams|roles)\.[a-z]+\b/.test(t.replace(/^---[\s\S]*?---/,'')))console.log(' ',k)}
console.log('rule 5: an open point'); for(const k of K)if(/Open:/.test(T[k].text))console.log(' ',k);
