// Demo token for the in-browser version. The whole app runs in one browser, so the token only
// needs to carry the user ID, the role and an expiry time.
const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = (s) => JSON.parse(decodeURIComponent(escape(atob(s))));
module.exports = {
  sign(payload) { return 'demo.' + enc({ ...payload, exp: Date.now() + 8 * 3600 * 1000 }); },
  verify(token) {
    if (!String(token).startsWith('demo.')) throw new Error('invalid token');
    const p = dec(token.slice(5));
    if (p.exp < Date.now()) throw new Error('expired');
    return p;
  },
};
