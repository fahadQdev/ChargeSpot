const { badRequest } = require('./errors');

/** SEC-01: validates req[part] against a zod schema and replaces it with the parsed value. */
function validate(schema, part = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(badRequest('Invalid input: ' + details.map((d) => `${d.field || 'body'} - ${d.message}`).join('; '), details));
    }
    if (part === 'query') req.validQuery = result.data; else req[part] = result.data;
    next();
  };
}

module.exports = { validate };
