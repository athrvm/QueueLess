function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    next();
  };
}

// Run after requireAuth and requireRole. Use this filter on the database operation itself.
function ownerScope(req, res, next) {
  const { organisation, id } = req.user;
  if (!organisation || !id || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Access denied' });
  }
  req.ownerFilter = { _id: organisation, owner: id, isActive: true };
  next();
}

module.exports = { requireRole, ownerScope };
