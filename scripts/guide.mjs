// Static, self-contained handbook. Input is limited to versioned project documentation and example images.
import { marked } from 'marked'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = [
  ['README.md', 'start', 'Start here'],
  ['docs/Features.md', 'features', 'Pages and projects'],
  ['docs/Parity.md', 'parity', 'Comparison with Notion'],
  ['docs/Codex.md', 'codex', 'Codex connection'],
  ['docs/Recovery.md', 'recovery', 'Backups and local AI'],
  ['docs/Verification.md', 'migration', 'Import and export'],
  ['docs/Development.md', 'development', 'Build and maintain'],
]
const get = (path) => readFileSync(resolve(root, path), 'utf8')
const uri = (name, type = 'image/png') => 'data:' + type + ';base64,' + readFileSync(name).toString('base64')
const icon = uri(resolve(root, 'assets/logo.svg'), 'image/svg+xml')
const styles = `:root{--ink:#232c29;--paper:white;--soft:#f6f7f4;--line:#e4e7e0;--muted:#656d68;--teal:#116450;--tint:#e2efe9;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--ink:#ededeb;--paper:#1d201e;--soft:#262a28;--line:#373b39;--muted:#aeb6b0;--teal:#8fdbc4;--tint:#253f36}}
*{box-sizing:border-box}
html{scroll-padding-top:28px}
body{background:var(--paper);color:var(--ink);font:16px/1.68 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:grid;grid-template-columns:290px minmax(0,1fr);margin:0}
aside{position:sticky;top:0;height:100vh;overflow:auto;border-right:1px solid var(--line);background:var(--soft);padding:34px 18px 36px}
.brand{display:flex;gap:12px;align-items:center;padding-left:10px;line-height:1.3;margin-bottom:22px}
.brand strong{font-size:20px;letter-spacing:-.03em}
.brand small{display:block;font-size:12px;color:var(--muted);margin-top:3px}
nav{margin-block:16px}
input{width:100%;font-size:14px;line-height:1.6;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink)}
:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
nav a,aside button{color:var(--ink);background:none;border:0;font-weight:500;font-size:14px;line-height:1.35;text-decoration:none;display:block;padding:10px 11px;border-radius:6px;cursor:pointer}
nav .main{font-weight:620}
nav .minor{padding:6px 10px 6px 25px;display:none;font-size:13px;color:var(--muted)}
nav .expanded .minor{display:block}
nav a:hover,aside button:hover,nav .active{background:var(--tint);color:var(--teal)}
aside button{color:var(--teal)}
#matches:empty{display:none}
#matches small{display:block;color:var(--muted);margin-top:5px}
aside p{color:var(--muted);font-size:13px;padding-left:10px}
main{min-width:0;width:100%;max-width:960px;margin-inline:auto;padding:52px clamp(25px,5vw,75px) 12vh}
article{min-width:0;overflow-wrap:anywhere;padding:15px 0 58px;border-bottom:1px solid var(--line);margin-bottom:56px}
article:last-child{border-bottom:none}
h1,h2,h3{letter-spacing:-.033em;line-height:1.23;overflow-wrap:anywhere}
h1{font-size:clamp(34px,4vw,50px);margin:10px 0 24px}
h1+p{font-size:1.13em}
h2{font-size:1.57em;margin:1.8em 0 .6em}
h3{font-size:1.23em;margin:1.6em 0 .55em}
a{color:var(--teal);text-underline-offset:3px}
strong{font-weight:610}
li{margin-bottom:.48em}
ul,ol{padding-left:23px}
p{margin:.65em 0}
em{color:var(--muted)}
.overline{font-weight:630;font-size:12px;letter-spacing:.08em;color:var(--teal);text-transform:uppercase}
pre,code{background:var(--soft);font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 5px;border-radius:4px;overflow-wrap:anywhere}
pre{border:1px solid var(--line);white-space:pre-wrap;tab-size:2;padding:16px;border-radius:9px}
pre code{padding:0}
blockquote{margin:15px 0;padding:10px 18px;border-left:3px solid var(--teal);background:var(--tint);border-radius:0 9px 9px 0}
blockquote p{margin:0}
.scroll{max-width:100%;overflow:auto;border:1px solid var(--line);border-radius:9px;margin:1.1em 0}
table{width:100%;font-size:14px;border-collapse:collapse;line-height:1.6}
th{text-align:left;background:var(--soft)}
th,td{padding:10px 14px;vertical-align:top;border-top:1px solid var(--line)}
td:first-child{min-width:150px;font-weight:530}
th{border:0}
article img{display:block;width:100%;margin:26px auto 18px;border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 24px #1927210e}
@media(max-width:780px){
 body{display:block;font-size:15px}
 aside{height:auto;position:static;border-right:none;border-bottom:1px solid var(--line);padding:19px}
 aside nav{display:flex;flex-wrap:wrap;margin:7px -9px 0}
 #matches{display:block}#matches:empty{display:none}
 nav .expanded .minor,aside button,aside p{display:none}
 nav .main{font-size:13px;padding:7px 9px}
 .brand{padding:0;margin-bottom:12px}
 .brand img{width:36px;height:36px}
 main{padding:24px 20px 60px}
 td:first-child{min-width:108px}
 th,td{padding:8px}
}
@media print{
 :root{--ink:#111;--paper:white;--soft:#f6f7f4;--line:#ddd;--teal:#126550;--tint:#f1f3f2}
 body{display:block;font-size:10pt}aside{display:none}main{padding:0}
 article{break-before:page;margin:0;padding:0}article:first-child{break-before:auto}
 tr,img,pre,blockquote,h2,h3{break-inside:avoid}
 h2,h3{break-after:avoid}table{font-size:9pt}.scroll{overflow:visible}
}`
const script = `'use strict';
const search=document.querySelector('input'),matches=document.querySelector('#matches'),toc=document.querySelector('#toc');
const headings=Array.from(document.querySelectorAll('main h1,main h2'));
function locate(){
 let h=headings[0];
 for(const el of headings){if(el.getBoundingClientRect().top>95)break;h=el}
 const current=toc.querySelector('[href="#'+h.id+'"]');
 if(current&&!current.classList.contains('active')){
   toc.querySelectorAll('.active,.expanded').forEach(n=>n.classList.remove('active','expanded'));
   current.classList.add('active');current.parentNode.classList.add('expanded')
 }
}
document.addEventListener('scroll',locate,{passive:true});locate();
function refresh(){
 matches.replaceChildren();
 const q=search.value.toLowerCase().trim();
 toc.style.display=q?'none':'';
 if(!q)return;
 const words=q.split(/\\s+/);
 for(const h of headings){
   let node=h.nextElementSibling,text=h.textContent+' ';
   while(node&&!['H1','H2'].includes(node.tagName)){
     text+=node.textContent+' ';node=node.nextElementSibling;
   }
   text=text.replace(/\\s+/g,' ');
   if(!words.every(s=>text.toLowerCase().includes(s)))continue;
   const link=document.createElement('a'),detail=document.createElement('small');
   link.href='#'+h.id;link.textContent=h.textContent;
   const i=Math.max(0,text.toLowerCase().indexOf(words[0])-26);
   detail.textContent=(i?'…':'')+text.slice(i,i+78)+(text.length>i+78?'…':'');
   link.append(detail);matches.append(link);
 }
 if(!matches.childElementCount){const p=document.createElement('p');p.textContent='No matches in the guide.';matches.append(p)}
}
search.addEventListener('input',refresh);
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search.focus();search.select()}
 if(e.key==='Escape'){search.value='';refresh();search.blur()}
 if(e.key==='Enter'&&document.activeElement===search){matches.querySelector('a')?.click();search.blur()}
});
document.querySelector('button').addEventListener('click',()=>window.print());`

export function writeGuide() {
  const config = JSON.parse(get('package.json'))
  const toc = [],
    articles = []
  for (const [index, [filename, key, title]] of files.entries()) {
    const dir = dirname(resolve(root, filename))
    const links = ['<a class="main" href="#' + key + '">' + title + '</a>']
    let i = 0
    const html = marked
      .parse(get(filename), { gfm: true, async: false })
      .replace(/<h1>/g, '<h1 id="' + key + '">')
      .replace(/<h2>(.*?)<\/h2>/g, (_, name) => {
        const id = key + '-' + ++i
        links.push('<a class="minor" href="#' + id + '">' + name + '</a>')
        return '<h2 id="' + id + '">' + name + '</h2>'
      })
      .replace(/href="([^"]+\.md)"/g, (_, file) => {
        const target = files.find(([path]) => resolve(root, path) === resolve(dir, file))
        if (!target) throw Error('Unknown document ' + file)
        return 'href="#' + target[1] + '"'
      })
      .replace(/src="([^"]+\.png)"/g, (_, file) => {
        const path = resolve(dir, file)
        if (!path.startsWith(resolve(root, 'docs/images') + '/')) throw Error('Unknown example image')
        return 'src="' + uri(path) + '"'
      })
      .replaceAll('<table>', '<div class="scroll"><table>')
      .replaceAll('</table>', '</table></div>')
    articles.push(
      '<article><div class="overline">Folio &nbsp; / &nbsp; ' +
        String(index + 1).padStart(2, '0') +
        ' &nbsp; ' +
        title +
        '</div>' +
        html +
        '</article>',
    )
    toc.push('<div>' + links.join('') + '</div>')
  }
  const hash = createHash('sha256').update(script).digest('base64')
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-" +
    hash +
    "'; base-uri 'none'; form-action 'none'"
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">
 <title>Folio · User guide</title><link rel="icon" href="${icon}"><style>${styles}</style></head>
 <body><aside><div class="brand"><img width="46" height="46" alt="" src="${icon}"><div><strong>Folio</strong><small>Mac guide · ${config.version}</small></div></div>
 <input type="search" aria-label="Search guide" placeholder="Search guide         ⌘ K" spellcheck="false" autocomplete="off">
 <nav id="matches" aria-live="polite"></nav><nav id="toc">${toc.join('')}</nav>
 <button type="button">Print or save as PDF</button><p>Available offline</p></aside>
 <main>${articles.join('')}</main><script>${script}</script></body></html>`
  writeFileSync(resolve(root, 'docs/Folio.html'), html)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeGuide()
