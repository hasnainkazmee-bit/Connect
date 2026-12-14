/** Render the approved marketing source for first paint and non-JavaScript visitors. */
import fs from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import ts from 'typescript';
import { build, transform } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BriefcaseBusiness, Building2, Mail, MessageSquare,
  FileText, Compass, Bookmark, Users, FilePenLine, Bell, ImagePlus, Ellipsis,
  Heart, MessageCircle, Play } from 'lucide-react';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFile(new URL(p,root),'utf8');
// Hint only the feed's static dependencies on home visits. Avoid downloading
// composer, account settings or editor bundles before a visitor needs them.
const manifest = JSON.parse(await read('apps/colabb/dist/.vite/manifest.json'));
const dependencies = (key, seen = new Set()) => {
  if (!manifest[key] || seen.has(key)) return seen;
  seen.add(key);
  for (const child of manifest[key].imports || []) dependencies(child,seen);
  return seen;
};
// Compress immutable assets once, not on every request. Only build assets
// are eligible. API responses, guest HTML and uploaded files are excluded.
const assets = new URL('apps/colabb/dist/assets/',root);
for (const name of await fs.readdir(assets)) {
  if (!/^[\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(name)) continue;
  const bytes = await fs.readFile(new URL(name,assets));
  if (bytes.length < 2048) continue;
  await fs.writeFile(new URL(name+'.br',assets),brotliCompressSync(bytes,{
    params:{[constants.BROTLI_PARAM_QUALITY]: 9},
  }));
  await fs.writeFile(new URL(name+'.gz',assets),gzipSync(bytes,{level:9}));
}
const shell = dependencies('index.html');
const feed = Object.keys(manifest).find(key => manifest[key].name === 'network');
if (!feed) throw new Error('Missing network bundle');
for (const [name, route] of [['feed',feed],['access','src/accounts.tsx']]) {
  const files = new Set();
  for (const key of dependencies(route)) {
    if (shell.has(key)) continue;
    const {file,css=[]} = manifest[key];
    for (const asset of [file,...css]) if (/^assets\/[\w.-]+\.(js|css)$/.test(asset)) files.add(asset);
  }
  const hints = [...files].map(file => file.endsWith('.css')
    ? '<link rel="preload" as="style" href="/'+file+'">'
    : '<link rel="modulepreload" crossorigin href="/'+file+'">').join('');
  await fs.writeFile(new URL('apps/colabb/dist/'+name+'-preload.html',root),hints);
}
const source=await read('apps/colabb/src/brand/marketing-template.ts');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {marketingView,marketingCSS}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const iconSource=await read('apps/colabb/src/brand/icons.tsx');
const icons=JSON.parse(iconSource.split(' = ',2)[1].split(';\n',1)[0]);
const I=(key,size=20)=>(icons[key]||icons['arrow-right']).replace(/width="24"/,'width="'+size+'"').replace(/height="24"/,'height="'+size+'"');
// Only small, static brand assets and the critical guest styles are inlined.
// The page can paint and its links can be used without the main JS or CSS.
const homePath = (await read('apps/colabb/src/brand/home-icon.tsx')).match(/className="colabb-home-solid"\s+d="([^"]+)"/)[1];
const sprite = Object.entries({ jobs:BriefcaseBusiness,
  companies:Building2, inbox:Mail, feed:MessageSquare, rfps:FileText, communities:Compass,
  saved:Bookmark, people:Users, draft:FilePenLine, bell:Bell, photo:ImagePlus,
  more:Ellipsis, heart:Heart, comment:MessageCircle, play:Play })
  .map(([id,Component]) => [id,renderToStaticMarkup(createElement(Component, {size:24,strokeWidth:1.8}))]);
sprite.push(['home','<svg viewBox="0 0 24 24" fill="currentColor"><path d="'+homePath+'"/></svg>'],
  ['mine',I('checklist',24)],['new',I('post-job',24)],['logo',await read('apps/colabb/public/brand/marks/lockup-nav.svg')]);
const symbols = sprite.map(([key,svg])=>svg.trim()
  .replace(/ width="[^"]+"/,'').replace(/ height="[^"]+"/,'')
  .replace(/^<svg /,'<symbol id="first-'+key+'" ')
  .replace(/<\/svg>$/,'</symbol>')).join('');
const critical = await transform(await read('apps/colabb/src/brand/first-feed.css'),{loader:'css',minify:true});
await fs.writeFile(new URL('apps/colabb/dist/feed-opening.html',root),
  '<style>'+critical.code+'</style><svg style="position:absolute;width:0;height:0" aria-hidden="true"><defs>'+symbols+'</defs></svg>');
const details = await build({
  entryPoints:[fileURLToPath(new URL('apps/colabb/src/brand/first-feed.ts',root))],
  bundle:true, minify:true, write:false, format:'iife', platform:'browser', target:'es2020',
});
await fs.writeFile(new URL('apps/colabb/dist/feed-details.js',root),details.outputFiles[0].contents);
const companySource=await read('apps/colabb/src/brand/marketing-companies.ts');
const companyModule=ts.transpileModule(companySource,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {marketingCompanySnapshot:publicCompanies}=await import('data:text/javascript;base64,'+Buffer.from(companyModule).toString('base64'));
// Server-render the same React cards used in Network, not a second HTML replica.
const previewBundle=await build({
 stdin:{contents:`import {createElement} from 'react'; import {renderToStaticMarkup} from 'react-dom/server'; import {MemoryRouter} from 'react-router-dom'; import {NetworkMarketingPreview} from './apps/colabb/src/brand/network-preview.tsx'; export const renderNetworkPreview=kind=>renderToStaticMarkup(createElement(MemoryRouter,null,createElement(NetworkMarketingPreview,{kind})));`,resolveDir:fileURLToPath(root)},
 bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',loader:{'.css':'empty'},
 external:['react','react/*','react-dom/*','react-router-dom','lucide-react'],
});
const previewModule={exports:{}};
new Function('require','module','exports',previewBundle.outputFiles[0].text)(createRequire(import.meta.url),previewModule,previewModule.exports);
const {renderNetworkPreview}=previewModule.exports;
const photoSource=await read('apps/colabb/src/brand/marketing-photos.ts');
const photoModule=ts.transpileModule(photoSource,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {marketingPhoto}=await import('data:text/javascript;base64,'+Buffer.from(photoModule).toString('base64'));
const pages={home:'/',hire:'/hire',work:'/find-work',how:'/how-it-works',story:'/our-story',network:'/network'};
for(const page of Object.keys(pages)){
 let body=marketingView({state:{marketingPage:page},I,photo:marketingPhoto,renderNetworkPreview,companyLogo:id=>`<img src="/assets/demo-logos/demo-${id==='riverbend'?'riverbend-renewables-crew':'summit-grid-electric'}-mark.svg" alt=""/>`,publicCompanies});
 body=body.replace(/<button([^>]*data-action="([^"]+)"[^>]*)>([\s\S]*?)<\/button>/g,(all,attrs,action,label)=>{
 const value=attrs.match(/data-value="([^"]*)"/)?.[1]||'';
 const href=action==='marketing-page'?pages[value]:action==='marketing-start'?(value==='post-job'?'/jobs/new':'/claim'):action==='marketing-signin'?'/signin':action==='marketing-signup'?'/signup':action==='marketing-jobs'?'/jobs':action==='marketing-companies'||action==='marketing-need-companies'||action==='marketing-profile'?'/providers':null;
 return href?`<a${attrs} href="${href}">${label}</a>`:all;
 });
 const header=`<header class="mk-header"><div class="mk-header-inner"><a class="mk-brand" href="/" aria-label="Colabb beta, home"><img src="/brand/marks/lockup-nav.svg" alt="Colabb" width="349.4285" height="52"/><span class="colabb-beta-mark" aria-hidden="true">BETA</span></a><nav class="mk-nav" aria-label="Main navigation"><span class="colabb-nav-side"><a href="/jobs">Jobs</a><a href="/jobs/mine">My jobs</a></span><a href="/network" class="colabb-home-link" aria-label="Home" title="Home"><svg class="colabb-home-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path class="colabb-home-outline" d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8 M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path class="colabb-home-solid" d="M10.709 2.472a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 .709-1.528z"/></svg></a><span class="colabb-nav-side"><a href="/providers">Companies</a><a href="/inbox">Inbox</a></span></nav><div class="mk-header-actions"><a class="mk-btn" href="/jobs/new"><span class="colabb-icon" aria-hidden="true">${I('post-job',17)}</span>Post a job</a><a class="mk-btn mk-primary" href="/signin">Sign in</a></div></div></header>`;
 await fs.writeFile(new URL(`apps/colabb/dist/marketing-${page}.html`,root),`${header}<main class="app-main colabb-marketing">${body}</main><footer class="seo-footer"><a href="/services">Browse services and locations</a><a href="/help">Help</a><a href="/help/privacy">Privacy</a><a href="/our-story">A Sunhub company</a></footer>`);
}
