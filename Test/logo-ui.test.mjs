import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';

class Node {
  children = [];
  handlers = {};
  files = [];
  dataset = {};
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this.handlers[name] = callback; }
  attributes = {};
  setAttribute(name, value) { this.attributes[name] = value; }
  remove() { this.removed = true; }
  pause() {}
  focus() {}
  reset() {}
  showModal() {}
  close() {}
  insertCell() { const cell = new Node(); this.append(cell); return cell; }
  get firstElementChild() { return this.children[0]; }
  get lastElementChild() { return this.children.at(-1); }
}
const publicDirectory = new URL('../public/', import.meta.url);

test('Senderlogos folgen der Kachelauswahl; Upload und Ausblenden haben Vorrang', async () => {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id,new Node());
    return elements.get(id);
  };
  const map = JSON.parse(readFileSync(new URL('station-logos.json', publicDirectory), 'utf8'));
  const swr = map.find(e => e.names.includes('SWR3'));
  const dlf = map.find(e => e.names.includes('Dlf'));
  const custom = 'data:image/png;base64,test';
  let responsePresets = [{id:'p1',name:'SWR 3',color:'#245b66',logo:custom,logoHidden:false}];
  let payload;
  const mock = async (path,options) => {
    let response;
    if (path === '/station-logos.json') response = map;
    else if (path.endsWith('/presets')) response = responsePresets;
    else if (path.endsWith('/status')) response = {mode:'hardware',revision:0,selected:null,signal:null};
    else if (path.endsWith('/catalog')) response = {stations:[{name:'SWR 3',index:0},{name:'DLF',index:1},{name:'Ohne Treffer',index:2}]};
    else if (path.endsWith('/presets/p1')) {
      payload = JSON.parse(options.body);
      responsePresets = [{id:'p1',...payload}];
      response = responsePresets;
    } else throw Error(path);
    return {ok:true,json:async()=>response};
  };
  const context = createContext({
    document:{getElementById:get,createElement:()=>new Node()},
    fetch:mock, setTimeout:()=>{}, Option:class {constructor(text,value){Object.assign(this,{text,value});}}
  });
  new Script(readFileSync(new URL('radio.js', publicDirectory), 'utf8')).runInContext(context);
  await setImmediate();
  const tile = () => get('programmes').firstElementChild;
  const play = () => tile().firstElementChild;
  const image = () => play().firstElementChild.src;
  const label = () => play().lastElementChild;
  const open = () => tile().lastElementChild.handlers.click();
  const save = () => get('preset-form').handlers.submit({preventDefault(){}});
  const choose = name => {get('station').value=name; get('station').handlers.change();};
  assert.equal(image(),custom);
  assert.equal(label().hidden,true);
  assert.equal(play().attributes['aria-label'],'SWR 3');
  open();
  await save();
  assert.equal(payload.logo,custom);
  open();
  choose('DLF');
  assert.equal(get('logo-credit').hidden,false);
  await save();
  assert.equal(payload.logo,'');
  assert.equal(image(),dlf.image);
  open();
  get('remove-logo').checked=true;
  get('remove-logo').handlers.change();
  await save();
  assert.equal(payload.logoHidden,true);
  assert.equal(image(),undefined);
  open();
  choose('SWR 3');
  await save();
  assert.equal(payload.logoHidden,false);
  assert.equal(image(),swr.image);
  play().firstElementChild.handlers.error();
  assert.equal(play().firstElementChild.removed,true);
  assert.equal(label().hidden,false);
  open();
  choose('Ohne Treffer');
  await save();
  assert.equal(image(),undefined);
});
