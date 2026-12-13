#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {withBrowser} from './browser.mjs';

const {values, positionals} = parseArgs({allowPositionals:true, options:{
  out:{type:'string', default:'figures'}, theme:{type:'string', default:'both'},
  width:{type:'string', default:'900'}, scale:{type:'string', default:'2'}, help:{type:'boolean',short:'h'},
}});
if (values.help || !positionals.length) {
  console.log('node render/render.mjs drawing.svg [layout.html ...] [--out figures] [--theme light|dark|both] [--width 900] [--scale 2]');
  process.exit(values.help ? 0 : 1);
}
const themes = values.theme === 'both' ? ['light','dark'] : [values.theme];
if (!themes.every(t => ['light','dark'].includes(t))) throw Error('Expected light, dark or both');
const width = Number(values.width), scale = Number(values.scale);
if (!Number.isInteger(width) || width < 1 || width > 8192 || !(scale > 0 && scale <= 4)) throw Error('Invalid width or scale');
const css = fs.readFileSync(new URL('tokens.css', import.meta.url), 'utf8');

// Trusted, static drawings only. Parse SVG as XML to preserve case and reject malformed markup.
async function layout({source, svg, theme, css, width}) {
  document.open();
  document.write('<!doctype html><html><head></head><body></body></html>');
  document.close();
  const parser = new DOMParser();
  document.documentElement.dataset.theme = theme;
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
  document.head.append(policy);
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  let height, vector;
  if (svg) {
    const doc = parser.parseFromString(source, 'image/svg+xml');
    const root = doc.documentElement;
    if (doc.querySelector('parsererror') || !(root instanceof SVGSVGElement)) throw Error('Expected valid SVG with xmlns="http://www.w3.org/2000/svg"');
    const box = root.viewBox.baseVal;
    if (!(box.width > 0 && box.height > 0)) throw Error('Provide a positive SVG viewBox');
    width = Math.ceil(box.width);
    height = Math.ceil(box.height);
    root.dataset.theme = theme;
    root.setAttribute('width', width);
    root.setAttribute('height', height);
    const sheet = doc.createElementNS(root.namespaceURI, 'style');
    sheet.textContent = css;
    const bg = doc.createElementNS(root.namespaceURI, 'rect');
    for (const k of ['x','y','width','height']) bg.setAttribute(k, box[k]);
    bg.setAttribute('fill', 'var(--bg)');
    root.prepend(sheet, bg);
    vector = new XMLSerializer().serializeToString(root);
    const drawing = document.importNode(root, true);
    drawing.style.display = 'block';
    document.body.append(drawing);
  } else {
    const doc = parser.parseFromString(source, 'text/html');
    document.head.append(...doc.head.querySelectorAll('style'));
    document.body.replaceWith(doc.body);
  }
  await document.fonts.ready;
  await Promise.all(Array.from(document.images, img => img.decode()));
  height ??= Math.ceil(Math.max(document.body.getBoundingClientRect().bottom, document.body.scrollHeight));
  if (!height) throw Error('Empty drawing');
  const warnings = new Set();
  const labels = [];
  for (const node of document.querySelectorAll('body *')) {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const text = node.matches('text') || (!node.closest('svg') && !node.childElementCount && node.textContent.trim());
    if (!text) continue;
    const name = node.textContent.trim().slice(0, 35);
    if (rect.left < -1 || rect.top < -1 || rect.right > width+1 || rect.bottom > height+1) warnings.add('Outside canvas: ' + name);
    if (parseFloat(getComputedStyle(node).fontSize) < 12) warnings.add('Small type: ' + name);
    for (const [r, other] of labels) {
      if (Math.min(r.right,rect.right)-Math.max(r.left,rect.left)>2 && Math.min(r.bottom,rect.bottom)-Math.max(r.top,rect.top)>2)
        warnings.add('Possible overlap: ' + other + ' / ' + name);
    }
    labels.push([rect,name]);
  }
  if (document.body.scrollWidth > width+1 && !svg) warnings.add('Horizontal overflow');
  return {width, height, vector, warnings:[...warnings]};
}

fs.mkdirSync(values.out, {recursive:true});
await withBrowser(async send => {
  for (const file of positionals) {
    const {name, ext} = path.parse(file);
    if (!['.svg','.html'].includes(ext)) throw Error(`Use .svg or .html, not ${ext}`);
    const source = fs.readFileSync(file,'utf8');
    for (const theme of themes) {
      const base = path.join(values.out, `${name}.${theme}`);
      await send('Emulation.setDeviceMetricsOverride', {width, height:800, deviceScaleFactor:scale, mobile:false});
      await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme',value:theme}]});
      const args = {source, svg:ext === '.svg', theme, css, width};
      const response = await send('Runtime.evaluate', {expression:`(${layout})(${JSON.stringify(args)})`, returnByValue:true, awaitPromise:true});
      if (response.exceptionDetails) throw Error(`${file}: ${response.exceptionDetails.exception?.description ?? response.exceptionDetails.text}`);
      const result = response.result.value;
      if (result.width * result.height * scale ** 2 > 64000000) throw Error('Image exceeds 64 megapixels');
      for (const warning of result.warnings) console.warn(`${base}: ${warning}`);
      const {data} = await send('Page.captureScreenshot', {captureBeyondViewport:true, clip:{x:0,y:0,width:result.width,height:result.height,scale:1}});
      fs.writeFileSync(`${base}.png`, Buffer.from(data,'base64'));
      if (result.vector) fs.writeFileSync(`${base}.svg`, result.vector);
      console.log(`${base}.png${result.vector ? ' + SVG' : ''}`);
    }
  }
});
