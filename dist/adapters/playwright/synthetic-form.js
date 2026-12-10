import { request } from 'node:http';
import { syntheticTarget } from '../../core/generation/target.js';
// 合成应用自愿采用的精确、无脚本标记协议。未匹配的字节绝不交给浏览器。
const FORM = /^<!doctype html><html lang="en"><title>[A-Za-z0-9 ]{1,48}<\/title><form method="post"><label>[A-Za-z0-9 ]{1,40}<input name="(?:nick|nickname|value)" maxlength="(?:[1-9]|1[0-6])"><\/label><button>(?:Save|Apply|Validate|Check)<\/button><\/form><output role="status">(?:Ready|Saved|Required)<\/output><\/html>$/;
export async function syntheticHtml(target, method, body) {
    const endpoint = syntheticTarget(target);
    if ((method !== 'GET' && method !== 'POST') || (method === 'GET' && body !== null) || (method === 'POST' && (!body || !/^(?:nick|nickname|value)=A{0,16}$/.test(body))))
        throw new Error('request-blocked');
    return new Promise((ok, bad) => {
        // No redirects, proxy env, cookie jar, credential forwarding or response-header forwarding.
        const req = request(endpoint, { method, agent: false, headers: method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {} }, res => {
            if (res.statusCode !== 200 || res.headers['x-testops-synthetic'] !== 'form-v1' || !/^text\/html(?:;\s*charset=utf-8)?$/i.test(res.headers['content-type'] ?? '')) {
                req.destroy(new Error('not-opted-in'));
                return;
            }
            let size = 0;
            const chunks = [];
            res.on('data', (chunk) => { size += chunk.length; if (size > 2048)
                req.destroy(new Error('response-limit'));
            else
                chunks.push(chunk); });
            res.once('error', bad);
            res.once('end', () => { const html = Buffer.concat(chunks).toString('utf8'); if (!FORM.test(html) || html.trimEnd() !== html)
                bad(new Error('unsafe-markup'));
            else
                ok(html); });
        });
        const timeout = setTimeout(() => req.destroy(new Error('timeout')), 2000);
        req.once('close', () => clearTimeout(timeout));
        req.once('error', bad);
        req.end(body);
    });
}
