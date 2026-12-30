import test from 'node:test';
import assert from 'node:assert/strict';
import {renderChat} from '../src/models/chat-markdown.mjs';
test('bold, escaped bullets and paragraphs',()=>{
 const out=renderChat('Olá!\n\n- **Critérios**\n\\- \\*\\*Setor\\*\\*');
 assert.match(out,/<ul>/);
 assert.match(out,/<strong>Critérios<\/strong>/);
 assert.match(out,/<li><strong>Setor<\/strong><\/li>/);
});
test('no live HTML, links or remote images',()=>{
 const out=renderChat('<script>alert(1)</script>\n![a](https://example.com)\n[x](https://example.com)');
 assert.doesNotMatch(out,/<(script|img|a)\b/);
});
test('code stays literal and tables are rendered',()=>{
 assert.match(renderChat('`**x**`'),/<code>\*\*x\*\*<\/code>/);
 assert.match(renderChat('|Lote|Área|\n|---|---|\n|1|100|'),/<td>100<\/td>/);
});
