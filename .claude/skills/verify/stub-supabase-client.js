/**
 * STUB do cliente Supabase para verificação local (sem rede).
 * Servido no lugar de js/supabase-client.js via interceptação do puppeteer.
 * Store em localStorage para que persistência sobreviva a F5.
 */
const USER = { id: 'stub-user-1', email: 'stub@teste.dev' };
const DB_KEY = '__stub_db__';

function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return comContas(JSON.parse(raw));
  } catch (_) {}
  return comContas({
    trades: [],
    user_preferences: [{ user_id: USER.id, active_block_index: 1, theme: 'dark' }],
    trading_plans: []
  });
}
// Como a seção 13 do schema: sempre há uma conta, e operação sem conta cai nela
function comContas(db) {
  if (!db.accounts?.length) db.accounts = [{ id: 'stub-conta-1', user_id: USER.id, name: 'Conta principal', active_block_index: 1, created_at: '2026-01-01T00:00:00Z' }];
  db.trades.forEach(t => { t.account_id ??= db.accounts[0].id; });
  return db;
}
function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

let idSeq = 1;
function nextId() { return 'stub-id-' + (Date.now() + '-' + (idSeq++)); }

function matches(row, filters) {
  return filters.every(f => String(row[f.col]) === String(f.val));
}

class Query {
  constructor(table) {
    this.table = table;
    this.op = 'select';
    this.filters = [];
    this.orders = [];
    this.payload = null;
    this.wantSingle = false;
    this.wantMaybe = false;
    this.returning = false;
  }
  select() { if (this.op !== 'select') this.returning = true; return this; }
  range(from, to) { this.faixa = [from, to]; return this; }
  eq(col, val) { this.filters.push({ col, val }); return this; }
  order(col, opts) { this.orders.push({ col, asc: !opts || opts.ascending !== false }); return this; }
  maybeSingle() { this.wantMaybe = true; return this; }
  single() { this.wantSingle = true; return this; }
  insert(payload) { this.op = 'insert'; this.payload = payload; return this; }
  update(payload) { this.op = 'update'; this.payload = payload; return this; }
  upsert(payload, opts) { this.op = 'upsert'; this.payload = payload; this.onConflict = (opts && opts.onConflict) || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }

  _exec() {
    const db = loadDB();
    const rows = db[this.table] || (db[this.table] = []);
    let result = null;

    if (this.op === 'select') {
      let out = rows.filter(r => matches(r, this.filters));
      for (const o of [...this.orders].reverse()) {
        out = out.slice().sort((a, b) => (a[o.col] > b[o.col] ? 1 : a[o.col] < b[o.col] ? -1 : 0) * (o.asc ? 1 : -1));
      }
      this.count = out.length;
      result = this.faixa ? out.slice(this.faixa[0], this.faixa[1] + 1) : out;
    } else if (this.op === 'insert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = list.map(p => ({ id: nextId(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...p }));
      rows.push(...inserted);
      result = inserted;
    } else if (this.op === 'update') {
      const hit = [];
      for (const r of rows) {
        if (matches(r, this.filters)) { Object.assign(r, this.payload, { updated_at: new Date().toISOString() }); hit.push(r); }
      }
      result = hit;
    } else if (this.op === 'upsert') {
      const key = this.onConflict;
      const idx = rows.findIndex(r => String(r[key]) === String(this.payload[key]));
      if (idx >= 0) rows[idx] = { ...rows[idx], ...this.payload, updated_at: new Date().toISOString() };
      else rows.push({ ...this.payload, updated_at: new Date().toISOString() });
      result = [this.payload];
    } else if (this.op === 'delete') {
      // Como no banco: devolve o que apagou, e conta com operação é recusada
      result = rows.filter(r => matches(r, this.filters));
      if (this.table === 'accounts') {
        if (db.trades.some(t => result.some(c => c.id === t.account_id))) return { data: null, error: { code: '23503', message: 'stub: conta com operações' } };
        db.user_preferences.forEach(p => { if (result.some(c => c.id === p.active_account_id)) p.active_account_id = null; });
      }
      db[this.table] = rows.filter(r => !result.includes(r));
    }

    saveDB(db);

    let data = result;
    if (this.wantSingle || this.wantMaybe) {
      data = result && result.length ? result[0] : null;
      if (this.wantSingle && data === null) return { data: null, error: { message: 'stub: nenhuma linha (single)' } };
    }
    return { data, error: null, count: this.count ?? null };
  }

  then(resolve, reject) {
    try { resolve(this._exec()); } catch (e) { resolve({ data: null, error: { message: String(e) } }); }
  }
}

const session = { user: USER, access_token: 'stub-token' };
const authListeners = [];

export const supabase = {
  auth: {
    async getSession() { return { data: { session }, error: null }; },
    async refreshSession() { return { data: { session }, error: null }; },
    async getUser() { return { data: { user: USER }, error: null }; },
    async signInWithPassword() { return { data: { session, user: USER }, error: null }; },
    async signUp() { return { data: { session, user: USER }, error: null }; },
    async signOut() {
      // Como o SDK real: notifica os listeners para o app reagir ao logout
      setTimeout(() => authListeners.forEach(cb => cb('SIGNED_OUT', null)), 0);
      return { error: null };
    },
    async resetPasswordForEmail() { return { error: null }; },
    async updateUser() { return { data: { user: USER }, error: null }; },
    onAuthStateChange(cb) {
      authListeners.push(cb);
      setTimeout(() => cb('SIGNED_IN', session), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    }
  },
  from(table) { return new Query(table); },
  channel(name) {
    return { on() { return this; }, subscribe() { return this; } };
  },
  removeChannel() {},
  // Sem arquivos de verdade: todo print aparece como o ícone do app
  storage: { from() {
    return {
      async remove(caminhos) { console.info('[stub] apagados do Storage:', caminhos.join(', ')); return { data: [], error: null }; },
      async createSignedUrls(caminhos) { return { data: caminhos.map(path => ({ path, signedUrl: 'favicon.svg' })), error: null }; }
    };
  } }
};
