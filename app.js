/* =====================================================================
   配置：只需改这两行（Supabase 项目地址 + anon public key）
   ===================================================================== */
const CONFIG = {
  url: "",   // 例如 https://abcdefghijkl.supabase.co
  key: ""    // anon public key（eyJhbGciOi...）
};

const MAIN = '清梧夏小店';
const PARTNER = '包子有限公司';

/* ---------------- 基础工具 ---------------- */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const money = n => '¥' + (Number(n||0)).toFixed(2);
const nowIso = () => new Date().toISOString();
function fmtTime(iso){
  if(!iso) return '';
  const d = new Date(iso);
  if(isNaN(d)) return '';
  const p = x => String(x).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
let toastTimer;
function toast(msg){
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 2100);
}

/* ---------------- 数据库访问 ---------------- */
function cfg(){
  if(CONFIG.url && CONFIG.key) return CONFIG;
  const local = JSON.parse(localStorage.getItem('shop_cfg') || '{}');
  return local;
}
function isDemo(){ const c = cfg(); return !c.url || !c.key; }

/* ---------------- 演示模式：没配数据库时数据存在本机 ---------------- */
const DEMO_KEY = 'shop_demo_db';
const uid = () => (window.crypto && crypto.randomUUID)
  ? crypto.randomUUID()
  : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
function demoDb(){
  try{
    const raw = localStorage.getItem(DEMO_KEY);
    if(raw) return JSON.parse(raw);
  }catch(e){}
  const t = new Date().toISOString();
  const seed = {
    products: [
      { id: uid(), name: '柠檬气泡水', code: 'SP001', price: 9, stock: 20, note: '500ml', created_at: t },
      { id: uid(), name: '手作蛋糕', code: 'SP002', price: 28, stock: null, note: '6寸', created_at: t }
    ],
    sales_orders: [], order_items: [], chat_messages: []
  };
  localStorage.setItem(DEMO_KEY, JSON.stringify(seed));
  return seed;
}
function demoSave(db){ localStorage.setItem(DEMO_KEY, JSON.stringify(db)); }
function parsePath(path){
  const parts = path.split('?');
  const table = parts[0];
  const params = new URLSearchParams(parts[1] || '');
  const filters = []; let order = null, limit = null;
  params.forEach((v, k) => {
    if(k === 'select') return;
    if(k === 'order'){ const seg = v.split('.'); order = { col: seg[0], dir: (seg[1] || 'asc').toLowerCase() }; }
    else if(k === 'limit') limit = Number(v);
    else if(v.indexOf('eq.') === 0) filters.push({ col: k, val: v.slice(3) });
  });
  return { table: table, filters: filters, order: order, limit: limit };
}
function demoApi(path, opts){
  opts = opts || {};
  const db = demoDb();
  const q = parsePath(path);
  if(!db[q.table]) return Promise.reject(new Error('数据表不存在'));
  let rows = db[q.table].slice();
  for(let i = 0; i < q.filters.length; i++){
    const f = q.filters[i];
    rows = rows.filter(r => String(r[f.col]) === String(f.val));
  }
  if(q.order){
    rows.sort((a, b) => {
      const A = a[q.order.col], B = b[q.order.col];
      const r = A > B ? 1 : (A < B ? -1 : 0);
      return q.order.dir === 'desc' ? -r : r;
    });
  }
  if(q.limit) rows = rows.slice(0, q.limit);
  const method = opts.method || 'GET';
  if(method === 'GET') return Promise.resolve(rows);
  if(method === 'POST'){
    const body = JSON.parse(opts.body);
    const list = Array.isArray(body) ? body : [body];
    const out = [];
    for(let i = 0; i < list.length; i++){
      const r = list[i];
      if(q.table === 'products' && db.products.some(p => p.code === r.code)) return Promise.reject(new Error('这个编号已经存在'));
      if(q.table === 'sales_orders' && db.sales_orders.some(o => o.order_no === r.order_no)) return Promise.reject(new Error('该单据编号已被使用，请换一个编号'));
      const row = Object.assign({ id: uid(), created_at: new Date().toISOString() }, r);
      db[q.table].push(row);
      out.push(row);
    }
    demoSave(db);
    return Promise.resolve(out);
  }
  if(method === 'PATCH'){
    const body = JSON.parse(opts.body);
    for(let i = 0; i < rows.length; i++) Object.assign(rows[i], body);
    demoSave(db);
    return Promise.resolve(rows);
  }
  if(method === 'DELETE'){
    const ids = {};
    rows.forEach(r => { ids[r.id] = 1; });
    db[q.table] = db[q.table].filter(r => !ids[r.id]);
    demoSave(db);
    return Promise.resolve(null);
  }
  return Promise.resolve(null);
}

async function api(path, opts = {}){
  const c = cfg();
  if(!c.url || !c.key) return demoApi(path, opts);
  const res = await fetch(c.url.replace(/\/$/,'') + '/rest/v1/' + path, {
    method: opts.method || 'GET',
    headers: {
      apikey: c.key,
      Authorization: 'Bearer ' + c.key,
      'Content-Type': 'application/json',
      Prefer: opts.prefer || 'return=representation'
    },
    body: opts.body
  });
  const text = await res.text();
  if(!res.ok){
    let msg = '请求失败';
    try{
      const j = JSON.parse(text);
      msg = j.message || j.hint || msg;
      if(j.code === '23505') msg = '这个编号已经存在';
      else if(j.code === '23503') msg = '关联数据不存在';
      else if(j.code === '42P01') msg = '数据表还没建，请先执行建表脚本';
      else if(res.status === 401 || res.status === 403) msg = '数据库密钥不对或没有读写权限';
    }catch(e){}
    throw new Error(msg);
  }
  return text ? JSON.parse(text) : null;
}

/* ---------------- 状态 ---------------- */
const state = {
  identity: '',
  products: [],
  cart: [],       // {code,name,price,qty,stock}
  orders: [],
  orderFilter: 'all',
  messages: [],
  page: 'billing',
  chatTimer: null,
  orderNo: '',
  receiver: ''
};

/* ---------------- 入口 ---------------- */
function tryEnter(){
  const raw = $('#gateInput').value;
  const v = raw.replace(/[\u3000]/g,' ').trim();
  if(v === MAIN || v === PARTNER){
    state.identity = v;
    localStorage.setItem('shop_identity', v);
    enterApp();
  }else{
    $('#gateErr').textContent = '暗号不正确';
  }
}
function enterApp(){
  $('#gate').classList.add('hide');
  $('#app').classList.remove('hide');
  $('#idName').textContent = state.identity;
  $('#idRole').textContent = state.identity === MAIN ? '主店' : '合作商';
  switchPage('billing');
  loadProducts();
  loadOrders();
  startChat();
}

/* ---------------- 商品 ---------------- */
async function loadProducts(){
  try{
    state.products = await api('products?select=*&order=created_at.desc');
  }catch(e){
    toast(e.message);
    state.products = [];
  }
  renderBillList();
  renderProdList();
}
function stockText(p){
  return (p.stock === null || p.stock === undefined || p.stock === '') ? '不限库存' : ('库存 ' + p.stock);
}
function renderBillList(){
  const kw = ($('#billSearch').value || '').trim().toLowerCase();
  const list = state.products.filter(p =>
    !kw || (p.name||'').toLowerCase().includes(kw) || (p.code||'').toLowerCase().includes(kw));
  $('#billList').innerHTML = list.length ? list.map(p => {
    const inCart = state.cart.find(c => c.code === p.code);
    const qty = inCart ? inCart.qty : 0;
    return `<div class="p-item">
      <div class="meta">
        <div class="nm">${esc(p.name)}</div>
        <div class="sub2"><span>编号 ${esc(p.code)}</span><span>${esc(stockText(p))}</span></div>
      </div>
      <div class="p-price">${money(p.price)}</div>
      <button class="add-btn" data-add="${esc(p.code)}">＋${qty ? `<span class="badge">${qty}</span>` : ''}</button>
    </div>`;
  }).join('') : `<div class="empty">还没有商品，去「商品」里先添加</div>`;
  updateCartBar();
}
function renderProdList(){
  const kw = ($('#prodSearch').value || '').trim().toLowerCase();
  const list = state.products.filter(p =>
    !kw || (p.name||'').toLowerCase().includes(kw) || (p.code||'').toLowerCase().includes(kw));
  $('#prodList').innerHTML = list.length ? list.map(p => `
    <div class="p-item">
      <div class="meta">
        <div class="nm">${esc(p.name)}</div>
        <div class="sub2"><span>编号 ${esc(p.code)}</span><span>${esc(stockText(p))}</span>${p.note ? '<span>' + esc(p.note) + '</span>' : ''}</div>
      </div>
      <div class="p-price">${money(p.price)}</div>
      <div class="mini-actions">
        <button data-edit="${esc(p.code)}">改</button>
        <button class="del" data-del="${esc(p.code)}">删</button>
      </div>
    </div>`).join('') : `<div class="empty">还没有商品</div>`;
}

/* ---------------- 购物车 / 开单 ---------------- */
function addToCart(code){
  const p = state.products.find(x => x.code === code);
  if(!p) return;
  const found = state.cart.find(c => c.code === code);
  if(found) found.qty += 1;
  else state.cart.push({ code: p.code, name: p.name, price: Number(p.price||0), qty: 1, stock: p.stock });
  // 只更新这一行的角标，不重建列表，避免连点丢点击
  const btn = document.querySelector('[data-add="' + code.replace(/"/g, '\\"') + '"]');
  if(btn){
    btn.innerHTML = '＋' + (found ? '<span class="badge">' + found.qty + '</span>' : '');
  }
  updateCartBar();
}
function cartCount(){ return state.cart.reduce((s,c)=>s+c.qty,0); }
function cartTotal(){ return state.cart.reduce((s,c)=>s+c.qty*Number(c.price||0),0); }
function updateCartBar(){
  $('#selCount').textContent = '已选 ' + cartCount() + ' 件';
  $('#cartCount').textContent = cartCount() + ' 件';
  $('#cartAmount').textContent = money(cartTotal());
  $('#cartOpenBtn').disabled = state.cart.length === 0;
}
function renderCartSheet(){
  $('#cartLines').innerHTML = state.cart.length ? state.cart.map((c,i) => {
    const over = (c.stock !== null && c.stock !== undefined && c.stock !== '') && c.qty > Number(c.stock);
    return `<div class="line-item">
      <div class="n"><b>${esc(c.name)}</b><span>${esc(c.code)} · ${money(c.price)}${over ? ' · <span style="color:#c0392b">超出库存</span>' : ''}</span></div>
      <div class="qtybox">
        <button data-q="-1" data-i="${i}">−</button>
        <span class="${over?'warn':''}">${c.qty}</span>
        <button data-q="1" data-i="${i}">＋</button>
      </div>
      <button class="mini-actions del" data-rm="${i}" style="border:1px solid #f3d5d1;color:#c0392b;border-radius:8px;padding:6px 9px;font-size:12.5px">删</button>
    </div>`;
  }).join('') : `<div class="empty">还没有选商品</div>`;
  $('#cartTotal').textContent = money(cartTotal());
  $('#cartItems').textContent = cartCount() + ' 件';
}
async function saveOrder(){
  const no = ($('#orderNo').value || '').trim();
  const rc = ($('#receiver').value || '').trim();
  $('#orderNoErr').textContent = '';
  $('#receiverErr').textContent = '';
  if(!no){ $('#orderNoErr').textContent = '请填写单据编号'; return; }
  if(!/^\d+$/.test(no)){ $('#orderNoErr').textContent = '单据编号只能填数字'; return; }
  if(!rc){ $('#receiverErr').textContent = '请填写收货人'; return; }
  if(!state.cart.length){ toast('请先选商品'); return; }

  const btn = $('#saveOrderBtn');
  btn.disabled = true; btn.textContent = '保存中…';
  try{
    const dup = await api('sales_orders?select=id&order_no=eq.' + encodeURIComponent(no));
    if(dup && dup.length){ throw new Error('该单据编号已被使用，请换一个编号'); }

    const head = await api('sales_orders', {
      method: 'POST',
      body: JSON.stringify({
        order_no: no,
        receiver: rc,
        total: Number(cartTotal().toFixed(2)),
        item_count: cartCount(),
        created_by: state.identity
      })
    });
    const order = head[0];
    const rows = state.cart.map(c => ({
      order_id: order.id,
      product_name: c.name,
      product_code: c.code,
      price: Number(c.price||0),
      qty: c.qty,
      subtotal: Number((c.price * c.qty).toFixed(2))
    }));
    await api('order_items', { method: 'POST', body: JSON.stringify(rows) });

    state.cart = [];
    state.orderNo = ''; state.receiver = '';
    $('#orderNo').value = ''; $('#receiver').value = '';
    closeSheet('#cartSheet');
    renderBillList();
    await loadOrders();
    switchPage('orders');
    toast('开单成功：' + no);
  }catch(e){
    $('#orderNoErr').textContent = e.message;
  }finally{
    btn.disabled = false; btn.textContent = '保存开单';
  }
}

/* ---------------- 订单 ---------------- */
function statusOf(o){
  const n = (o.main_confirmed_at ? 1 : 0) + (o.partner_confirmed_at ? 1 : 0);
  return n === 0 ? 'pending' : (n === 1 ? 'half' : 'done');
}
function statusPill(o){
  const s = statusOf(o);
  if(s === 'pending') return '<span class="pill warn">待处理</span>';
  if(s === 'half') return '<span class="pill warn">待对方确认</span>';
  return '<span class="pill done">已完成</span>';
}
async function loadOrders(){
  try{
    state.orders = await api('sales_orders?select=*&order=created_at.desc&limit=200');
  }catch(e){
    toast(e.message); state.orders = [];
  }
  renderOrders();
}
function renderOrders(){
  const f = state.orderFilter;
  const list = state.orders.filter(o => f === 'all' || statusOf(o) === f);
  $('#orderList').innerHTML = list.length ? list.map(o => {
    const s = statusOf(o);
    const mineMain = state.identity === MAIN;
    const myConf = mineMain ? o.main_confirmed_at : o.partner_confirmed_at;
    return `<div class="o-card" data-open="${o.id}">
      <div class="o-top">
        <span class="o-no">${esc(o.order_no)}</span>
        ${statusPill(o)}
      </div>
      <div class="o-meta">
        <span>收货人 ${esc(o.receiver)}</span>
        <span>${esc(o.item_count)} 件</span>
        <span>${fmtTime(o.created_at)}</span>
      </div>
      <div class="confirm-line">
        <span class="${o.main_confirmed_at?'ok':'wait'}">主店 ${o.main_confirmed_at?('已确认 '+fmtTime(o.main_confirmed_at)):'待确认'}</span>
        <span class="${o.partner_confirmed_at?'ok':'wait'}">合作商 ${o.partner_confirmed_at?('已确认 '+fmtTime(o.partner_confirmed_at)):'待确认'}</span>
      </div>
      <div class="o-bottom">
        <span class="amt">${money(o.total)}</span>
        <div class="acts">
          ${s !== 'done'
            ? (myConf
                ? `<button class="btn-ghost" data-undo="${o.id}">撤回确认</button>`
                : `<button class="btn-solid" data-confirm="${o.id}">确认处理</button>`)
            : `<button class="btn-ghost" data-open2="${o.id}">看小票</button>`}
        </div>
      </div>
    </div>`;
  }).join('') : `<div class="empty">${f==='all'?'还没有订单':'这个状态下没有订单'}</div>`;
}
async function confirmOrder(id){
  const o = state.orders.find(x => x.id === id);
  if(!o) return;
  const isMain = state.identity === MAIN;
  if(o.main_confirmed_at && o.partner_confirmed_at) return toast('这张单已经完成');
  if(isMain && o.main_confirmed_at) return toast('你已经确认过了');
  if(!isMain && o.partner_confirmed_at) return toast('你已经确认过了');
  const body = isMain
    ? { main_confirmed_by: state.identity, main_confirmed_at: nowIso() }
    : { partner_confirmed_by: state.identity, partner_confirmed_at: nowIso() };
  try{
    await api('sales_orders?id=eq.' + id, { method: 'PATCH', body: JSON.stringify(body) });
    await loadOrders();
    const after = state.orders.find(x => x.id === id);
    toast(statusOf(after) === 'done' ? '双方已确认，订单完成' : '已确认，等待对方');
  }catch(e){ toast(e.message); }
}
async function undoConfirm(id){
  const o = state.orders.find(x => x.id === id);
  if(!o) return;
  if(o.main_confirmed_at && o.partner_confirmed_at) return toast('双方已确认，不能撤回');
  const isMain = state.identity === MAIN;
  const body = isMain
    ? { main_confirmed_by: null, main_confirmed_at: null }
    : { partner_confirmed_by: null, partner_confirmed_at: null };
  try{
    await api('sales_orders?id=eq.' + id, { method: 'PATCH', body: JSON.stringify(body) });
    await loadOrders();
    toast('已撤回确认');
  }catch(e){ toast(e.message); }
}

/* ---------------- 小票 ---------------- */
const C39 = {
  '0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw',
  '5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn',
  '*':'nwnnwnwnn'
};
function code39Svg(text, unit){
  unit = unit || 0.26;
  const digits = String(text).replace(/[^0-9]/g, '') || '0';
  const seq = '*' + digits + '*';
  let x = 0; const rects = [];
  for(let i = 0; i < seq.length; i++){
    const pat = C39[seq[i]] || C39['0'];
    for(let j = 0; j < 9; j++){
      const w = pat[j] === 'w' ? unit * 3 : unit;
      if(j % 2 === 0){
        rects.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="12"/>`);
      }
      x += w;
    }
    x += unit;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x.toFixed(2)} 12" preserveAspectRatio="none" style="width:100%;height:44px;display:block" shape-rendering="crispEdges"><g fill="#000">${rects.join('')}</g></svg>`;
}
function receiptHtml(o, items){
  const rows = (items||[]).map(it => `<tr>
    <td>${esc(it.product_name)}<br><span style="font-size:10px">${esc(it.product_code||'')}</span></td>
    <td class="r">${Number(it.price).toFixed(2)}</td>
    <td class="r">×${it.qty}</td>
    <td class="r">${Number(it.subtotal).toFixed(2)}</td>
  </tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>小票 ${esc(o.order_no)}</title>
  <style>
    @page{size:76mm auto;margin:3mm}
    *{box-sizing:border-box}
    body{margin:0;font-family:"Courier New",ui-monospace,monospace;color:#000;font-size:12px;line-height:1.45}
    .receipt{width:70mm;margin:0 auto;padding:0}
    .r-title{text-align:center;font-size:17px;font-weight:700;letter-spacing:3px;margin:0 0 2mm}
    .r-line{border-top:1px dashed #000;margin:2.5mm 0}
    .r-row{display:flex;justify-content:space-between;gap:6px;font-size:12px}
    table{width:100%;border-collapse:collapse;font-size:11.5px}
    th,td{padding:1mm 0;text-align:left;vertical-align:top}
    th{border-bottom:1px dashed #000;font-weight:600}
    td.r,th.r{text-align:right;white-space:nowrap}
    .r-total{display:flex;justify-content:space-between;font-size:14px;font-weight:700;margin-top:1mm}
    .r-barcode{margin:4mm 0 1mm}
    .r-code-text{text-align:center;font-size:11px;letter-spacing:2px}
    .r-foot{text-align:center;font-size:11px;margin-top:3mm}
  </style></head><body><div class="receipt">
    <div class="r-title">${MAIN}</div>
    <div class="r-line"></div>
    <div class="r-row"><span>单号</span><span>${esc(o.order_no)}</span></div>
    <div class="r-row"><span>收货人</span><span>${esc(o.receiver)}</span></div>
    <div class="r-row"><span>时间</span><span>${fmtTime(o.created_at)}</span></div>
    <div class="r-line"></div>
    <table><thead><tr><th>品名</th><th class="r">单价</th><th class="r">数量</th><th class="r">小计</th></tr></thead>
    <tbody>${rows}</tbody></table>
    <div class="r-line"></div>
    <div class="r-total"><span>合计</span><span>${money(o.total)}</span></div>
    <div class="r-row" style="margin-top:1mm"><span>共 ${o.item_count} 件</span><span></span></div>
    <div class="r-barcode">${code39Svg(o.order_no)}</div>
    <div class="r-code-text">${esc(String(o.order_no).replace(/[^0-9]/g,''))}</div>
    <div class="r-line"></div>
    <div class="r-foot">谢谢惠顾，欢迎再次光临</div>
  </div></body></html>`;
}
async function openOrderDetail(id){
  let o = state.orders.find(x => x.id === id);
  if(!o){
    try{ const r = await api('sales_orders?id=eq.' + id + '&select=*'); o = r[0]; }catch(e){ return toast(e.message); }
  }
  let items = [];
  try{ items = await api('order_items?order_id=eq.' + id + '&select=*'); }catch(e){}
  $('#detailBody').innerHTML = `<div class="receipt" style="box-shadow:none;width:100%;max-width:340px">${receiptInner(o, items)}</div>`;
  $('#detailPrint').onclick = () => printReceipt(o, items);
  openSheet('#detailSheet');
}
function receiptInner(o, items){
  const rows = (items||[]).map(it => `<tr>
    <td>${esc(it.product_name)}</td>
    <td class="r">${Number(it.price).toFixed(2)}</td>
    <td class="r">×${it.qty}</td>
    <td class="r">${Number(it.subtotal).toFixed(2)}</td>
  </tr>`).join('');
  return `
    <div class="r-title">${MAIN}</div>
    <div class="r-line"></div>
    <div class="r-row"><span>单号</span><span>${esc(o.order_no)}</span></div>
    <div class="r-row"><span>收货人</span><span>${esc(o.receiver)}</span></div>
    <div class="r-row"><span>时间</span><span>${fmtTime(o.created_at)}</span></div>
    <div class="r-line"></div>
    <table><thead><tr><th>品名</th><th class="r">单价</th><th class="r">数量</th><th class="r">小计</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="r-line"></div>
    <div class="r-total"><span>合计</span><span>${money(o.total)}</span></div>
    <div class="r-row" style="margin-top:1mm"><span>共 ${o.item_count} 件</span><span></span></div>
    <div class="r-barcode">${code39Svg(o.order_no)}</div>
    <div class="r-code-text">${esc(String(o.order_no).replace(/[^0-9]/g,''))}</div>
    <div class="r-line"></div>
    <div class="r-foot">谢谢惠顾，欢迎再次光临</div>`;
}
function printReceipt(o, items){
  const html = receiptHtml(o, items);
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden','true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(f);
  const d = f.contentWindow.document;
  d.open(); d.write(html); d.close();
  setTimeout(() => {
    try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ toast('打印被拦截，请允许弹出窗口'); }
    setTimeout(() => f.remove(), 1500);
  }, 260);
}

/* ---------------- 聊天 ---------------- */
async function loadMessages(silent){
  try{
    const rows = await api('chat_messages?select=*&order=created_at.desc&limit=60');
    state.messages = rows.slice().reverse();
    renderMessages();
  }catch(e){
    if(!silent) toast(e.message);
  }
}
function renderMessages(){
  const box = $('#chatList');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML = state.messages.length ? state.messages.map(m => `
    <div class="msg ${m.sender === state.identity ? 'mine' : ''}">
      <div class="bubble">
        <div class="who">${esc(m.sender)}</div>
        <div class="txt">${esc(m.content)}</div>
        <div class="when">${fmtTime(m.created_at)}</div>
      </div>
    </div>`).join('') : `<div class="empty">还没有消息</div>`;
  if(atBottom) box.scrollTop = box.scrollHeight;
}
async function sendMessage(){
  const input = $('#chatInput');
  const v = (input.value || '').trim();
  if(!v) return;
  input.value = '';
  try{
    await api('chat_messages', { method: 'POST', body: JSON.stringify({ sender: state.identity, content: v }) });
    await loadMessages(true);
    $('#chatList').scrollTop = $('#chatList').scrollHeight;
  }catch(e){ toast(e.message); input.value = v; }
}
function startChat(){
  loadMessages(true);
  if(state.chatTimer) clearInterval(state.chatTimer);
  state.chatTimer = setInterval(() => {
    if(document.hidden) return;
    if(state.page === 'chat') loadMessages(true);
  }, 3000);
}

/* ---------------- 弹层控制 ---------------- */
function openSheet(sel){ $(sel).classList.remove('hide'); }
function closeSheet(sel){ $(sel).classList.add('hide'); }
function closeAllSheets(){ $$('.mask').forEach(m => m.classList.add('hide')); }

/* ---------------- 商品表单 ---------------- */
let editingCode = null;
function openProductForm(code){
  editingCode = code || null;
  const p = code ? state.products.find(x => x.code === code) : null;
  $('#pfTitle').textContent = p ? '编辑商品' : '新增商品';
  $('#pfName').value = p ? p.name : '';
  $('#pfCode').value = p ? p.code : '';
  $('#pfPrice').value = p ? p.price : '';
  $('#pfStock').value = (p && p.stock !== null && p.stock !== undefined) ? p.stock : '';
  $('#pfNote').value = p ? (p.note || '') : '';
  $('#pfErr').textContent = '';
  openSheet('#productSheet');
}
async function saveProduct(){
  const name = ($('#pfName').value || '').trim();
  const code = ($('#pfCode').value || '').trim();
  const priceRaw = ($('#pfPrice').value || '').trim();
  const stockRaw = ($('#pfStock').value || '').trim();
  const note = ($('#pfNote').value || '').trim();
  $('#pfErr').textContent = '';
  if(!name){ $('#pfErr').textContent = '请填写商品名称'; return; }
  if(!code){ $('#pfErr').textContent = '请填写商品编号'; return; }
  if(priceRaw && isNaN(Number(priceRaw))){ $('#pfErr').textContent = '单价要填数字'; return; }
  if(stockRaw && !/^\d+$/.test(stockRaw)){ $('#pfErr').textContent = '库存要填数字，留空为不限'; return; }
  const body = {
    name, code,
    price: priceRaw ? Number(priceRaw) : 0,
    stock: stockRaw === '' ? null : Number(stockRaw),
    note: note || null
  };
  try{
    if(editingCode){
      if(editingCode !== code){
        await api('products?code=eq.' + encodeURIComponent(editingCode), { method: 'PATCH', body: JSON.stringify(body) });
      }else{
        await api('products?code=eq.' + encodeURIComponent(code), { method: 'PATCH', body: JSON.stringify(body) });
      }
    }else{
      await api('products', { method: 'POST', body: JSON.stringify(body) });
    }
    closeSheet('#productSheet');
    await loadProducts();
    toast('已保存');
  }catch(e){
    $('#pfErr').textContent = /23505/.test(e.message) ? '这个商品编号已经存在' : e.message;
  }
}
async function deleteProduct(code){
  if(!confirm('删除商品 ' + code + ' ？')) return;
  try{
    await api('products?code=eq.' + encodeURIComponent(code), { method: 'DELETE', prefer: 'return=minimal' });
    state.cart = state.cart.filter(c => c.code !== code);
    await loadProducts();
    toast('已删除');
  }catch(e){ toast(e.message); }
}

/* ---------------- 页面切换 ---------------- */
function switchPage(p){
  state.page = p;
  ['billing','products','orders','chat'].forEach(k => {
    $('#page-' + k).classList.toggle('hide', k !== p);
  });
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
  $('#cartbar').classList.toggle('hide', p !== 'billing');
  if(p === 'chat'){
    loadMessages(true);
    setTimeout(() => { const c = $('#chatList'); c.scrollTop = c.scrollHeight; }, 60);
  }
  if(p === 'orders') loadOrders();
}

/* ---------------- 事件绑定 ---------------- */
$('#gateBtn').addEventListener('click', tryEnter);
$('#gateInput').addEventListener('keydown', e => { if(e.key === 'Enter') tryEnter(); });

$('#nav').addEventListener('click', e => {
  const b = e.target.closest('button[data-p]');
  if(b) switchPage(b.dataset.p);
});

$('#billSearch').addEventListener('input', renderBillList);
$('#prodSearch').addEventListener('input', renderProdList);

$('#billList').addEventListener('click', e => {
  const b = e.target.closest('[data-add]');
  if(b) addToCart(b.dataset.add);
});
$('#prodList').addEventListener('click', e => {
  const ed = e.target.closest('[data-edit]');
  const dl = e.target.closest('[data-del]');
  if(ed) openProductForm(ed.dataset.edit);
  if(dl) deleteProduct(dl.dataset.del);
});

$('#newProductBtn').addEventListener('click', () => openProductForm(null));
$('#pfSave').addEventListener('click', saveProduct);

// 购物车弹层
$('#cartOpenBtn').addEventListener('click', () => {
  $('#orderNo').value = state.orderNo || '';
  $('#receiver').value = state.receiver || '';
  $('#orderNoErr').textContent = '';
  $('#receiverErr').textContent = '';
  renderCartSheet();
  openSheet('#cartSheet');
});
$('#cartLines').addEventListener('click', e => {
  const q = e.target.closest('[data-q]');
  const rm = e.target.closest('[data-rm]');
  if(q){
    const i = Number(q.dataset.i), d = Number(q.dataset.q);
    state.cart[i].qty += d;
    if(state.cart[i].qty <= 0) state.cart.splice(i,1);
    renderCartSheet(); renderBillList();
  }
  if(rm){
    state.cart.splice(Number(rm.dataset.rm), 1);
    renderCartSheet(); renderBillList();
  }
});
$('#saveOrderBtn').addEventListener('click', saveOrder);
$('#orderNo').addEventListener('input', e => {
  state.orderNo = e.target.value;
  $('#orderNoErr').textContent = '';
});
$('#receiver').addEventListener('input', e => {
  state.receiver = e.target.value;
  $('#receiverErr').textContent = '';
});

// 订单
$('#orderSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-f]');
  if(!b) return;
  state.orderFilter = b.dataset.f;
  $$('#orderSeg button').forEach(x => x.classList.toggle('on', x === b));
  renderOrders();
});
$('#orderList').addEventListener('click', e => {
  const c = e.target.closest('[data-confirm]');
  const u = e.target.closest('[data-undo]');
  const o2 = e.target.closest('[data-open2]');
  if(c){ e.stopPropagation(); return confirmOrder(c.dataset.confirm); }
  if(u){ e.stopPropagation(); return undoConfirm(u.dataset.undo); }
  if(o2){ e.stopPropagation(); return openOrderDetail(o2.dataset.open2); }
  const card = e.target.closest('[data-open]');
  if(card) openOrderDetail(card.dataset.open);
});

// 聊天
$('#chatSend').addEventListener('click', sendMessage);
$('#chatInput').addEventListener('keydown', e => { if(e.key === 'Enter') sendMessage(); });

// 关闭弹层
document.addEventListener('click', e => {
  const x = e.target.closest('[data-close]');
  if(x){ closeSheet('#' + x.dataset.close); }
  if(e.target.classList.contains('mask')) closeAllSheets();
});

/* ---------------- 数据库配置面板 ---------------- */
function openConfig(){
  const old = document.getElementById('cfgPanel');
  if(old) old.remove();
  const panel = document.createElement('div');
  panel.id = 'cfgPanel';
  panel.className = 'mask';
  panel.innerHTML = `<div class="sheet" style="max-width:430px">
    <div class="sheet-head"><h3>连接自己的数据库</h3><button class="x" data-closecfg="1">✕</button></div>
    <div class="sheet-body">
      <div class="field"><label>Project URL</label><input id="cfgUrl" placeholder="https://xxxx.supabase.co" autocomplete="off"></div>
      <div class="field"><label>anon public key</label><input id="cfgKey" placeholder="eyJhbGciOi..." autocomplete="off"></div>
      <div class="muted" style="font-size:12px;line-height:1.6">填好就连你自己的库，演示数据留在本机不动；点清除则回到演示模式。</div>
      <div class="err" id="cfgErr"></div>
    </div>
    <div class="sheet-foot" style="display:flex;gap:8px">
      <button class="btn-ghost" id="cfgClear" style="flex:none">清除</button>
      <button class="btn-primary" id="cfgSave">连接</button>
    </div>
  </div>`;
  document.body.appendChild(panel);
  const cur = JSON.parse(localStorage.getItem('shop_cfg') || '{}');
  if(cur.url) panel.querySelector('#cfgUrl').value = cur.url;
  if(cur.key) panel.querySelector('#cfgKey').value = cur.key;
  panel.addEventListener('click', e => { if(e.target === panel) panel.remove(); });
  panel.querySelector('[data-closecfg]').onclick = () => panel.remove();
  panel.querySelector('#cfgSave').onclick = () => {
    const url = panel.querySelector('#cfgUrl').value.trim();
    const key = panel.querySelector('#cfgKey').value.trim();
    if(!url || !key){ panel.querySelector('#cfgErr').textContent = '两个都要填'; return; }
    localStorage.setItem('shop_cfg', JSON.stringify({ url: url, key: key }));
    location.reload();
  };
  panel.querySelector('#cfgClear').onclick = () => { localStorage.removeItem('shop_cfg'); location.reload(); };
}

/* ---------------- 启动 ---------------- */
(function boot(){
  if(isDemo()){
    const tag = document.querySelector('header .idtag');
    if(tag && !document.getElementById('demoTag')){
      const b = document.createElement('button');
      b.id = 'demoTag';
      b.textContent = '演示';
      b.title = '当前用本机演示数据，点这里连自己的数据库';
      b.style.cssText = 'background:rgba(255,255,255,.28);border-radius:9px;padding:2px 7px;font-size:11px;color:#fff;margin-left:2px';
      b.onclick = e => { e.stopPropagation(); openConfig(); };
      tag.appendChild(b);
    }
  }
  const saved = localStorage.getItem('shop_identity');
  if(saved === MAIN || saved === PARTNER){
    state.identity = saved;
    enterApp();
  }
})();
