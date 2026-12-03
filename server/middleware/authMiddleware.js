const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/security');
const db = require('../db');
const { getLicenseConfig } = require('../utils/restaurantConfig');

const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }
};

const authorize = (roles = []) => {
  if (typeof roles === 'string') {
    roles = [roles];
  }
  return (req, res, next) => {
    if (!req.user) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    const role = req.user.role;
    const allowedDirectly = !roles.length || roles.includes(role);
    const superAdminOnAdminRoute = role === 'superadmin' && roles.includes('admin');
    if (!allowedDirectly && !superAdminOnAdminRoute) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    next();
  };
};

const requireFeature = (featureProp, { allowSuperAdmin = false } = {}) => {
  return (req, res, next) => {
    if (allowSuperAdmin && req.user?.role === 'superadmin') {
      return next();
    }
    const { features } = getLicenseConfig(db);
    if (features[featureProp] === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        feature: featureProp,
        message: 'This module is disabled by the Super Admin.'
      });
    }
    next();
  };
};

module.exports = { authenticate, authorize, requireFeature };
