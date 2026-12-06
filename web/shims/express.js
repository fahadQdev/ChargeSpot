// Minimal Express-compatible router for the in-browser version: it runs the same route handlers
// from server/routes.js, with req.params, req.query, req.body, req.get() and res.status().json().
function compile(path) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  return { re, keys };
}
function Router() {
  const routes = [];
  const add = (method) => (path, ...handlers) => routes.push({ method, ...compile(path), handlers });
  const router = { get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'), routes };
  router.handle = (req, res) => new Promise((resolve, reject) => {
    const route = routes.find((r) => r.method === req.method && r.re.test(req.path));
    if (!route) return resolve(false);
    const m = req.path.match(route.re);
    req.params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    let i = 0;
    const next = (err) => {
      if (err) return reject(err);
      const h = route.handlers[i++];
      if (!h) return resolve(true);
      try { h(req, res, next); if (res.sent) resolve(true); } catch (e) { reject(e); }
    };
    next();
  });
  return router;
}
module.exports = { Router, default: { Router } };
