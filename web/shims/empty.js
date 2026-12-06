// Node-only modules (fs, path) are not used by the in-browser version.
const noop = () => {};
module.exports = { existsSync: () => false, mkdirSync: noop, writeFileSync: noop, readFileSync: () => '', unlinkSync: noop, join: (...p) => p.join('/'), dirname: (p) => p };
