/**
 * RBAC Middleware Factory
 * Returns middleware that checks if the authenticated user's role
 * is included in the list of allowed roles.
 *
 * Usage: authorize('admin') or authorize('user', 'admin')
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — no user attached to request',
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden — role '${req.user.role}' does not have access to this resource`,
      });
    }

    next();
  };
};

module.exports = { authorize };
