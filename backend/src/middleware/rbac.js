/**
 * Role-based access control (RBAC) middleware: restricts route access to
 * specified supply chain roles.
 */
const ApiError = require('../utils/apiError');

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(
          403,
          `Access denied. Required role: ${allowedRoles.join(' or ')}.`
        )
      );
    }

    return next();
  };
}

module.exports = { authorize };
