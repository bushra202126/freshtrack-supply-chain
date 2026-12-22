const ApiError = require('../utils/apiError');

/**
 * Validates req.body, req.query, and/or req.params with Zod schemas.
 * Stores parsed results on req.validated (Express 5 compatible; does not mutate read-only req.query).
 */
function validate({ body, query, params } = {}) {
  return (req, res, next) => {
    try {
      req.validated = req.validated || {};

      if (body) {
        const parsedBody = body.parse(req.body ?? {});
        req.validated.body = parsedBody;
        req.body = parsedBody;
      }

      if (query) {
        req.validated.query = query.parse(req.query ?? {});
      }

      if (params) {
        req.validated.params = params.parse(req.params ?? {});
      }

      next();
    } catch (err) {
      if (err.name === 'ZodError') {
        const details = err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message
        }));
        return next(new ApiError(400, 'Validation failed.', details));
      }
      return next(err);
    }
  };
}

module.exports = { validate };
