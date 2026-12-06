// Browser stand-in for node:sqlite's DatabaseSync, built on sql.js (SQLite compiled to WebAssembly).
// It offers the same small API the server code uses: exec(), prepare().get/all/run().
class StatementSync {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  _bind(params) { return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p)); }
  get(...params) {
    const st = this.db.raw.prepare(this.sql);
    try { st.bind(this._bind(params)); return st.step() ? st.getAsObject() : undefined; } finally { st.free(); }
  }
  all(...params) {
    const st = this.db.raw.prepare(this.sql);
    const rows = [];
    try { st.bind(this._bind(params)); while (st.step()) rows.push(st.getAsObject()); return rows; } finally { st.free(); }
  }
  run(...params) {
    const st = this.db.raw.prepare(this.sql);
    try { st.bind(this._bind(params)); st.step(); } finally { st.free(); }
    const changes = this.db.raw.getRowsModified();
    const id = this.db.raw.exec('SELECT last_insert_rowid() AS id')[0].values[0][0];
    this.db.dirty = true;
    return { changes, lastInsertRowid: id };
  }
}

class DatabaseSync {
  constructor(bytes) {
    this.raw = bytes ? new globalThis.__SQL.Database(bytes) : new globalThis.__SQL.Database();
    this.dirty = false;
  }
  exec(sql) { this.raw.exec(sql); this.dirty = true; }
  prepare(sql) { return new StatementSync(this, sql); }
  export() { return this.raw.export(); }
}

module.exports = { DatabaseSync };
