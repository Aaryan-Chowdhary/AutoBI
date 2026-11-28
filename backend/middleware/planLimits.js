import { query } from '../db.js';

export const MASTER_EMAIL = 'swapnaaaryanchowdhary@gmail.com';

export const PLAN_LIMITS = {
  basic: {
    maxDatasets: 3,
    maxDashboards: 2,
    maxStorageBytes: 50 * 1024 * 1024, // 50 MB
    maxAiRequestsPerDay: 10,
    canExport: false,
  },
  pro: {
    maxDatasets: Infinity,
    maxDashboards: Infinity,
    maxStorageBytes: 5 * 1024 * 1024 * 1024, // 5 GB
    maxAiRequestsPerDay: Infinity,
    canExport: true,
  },
  master: {
    maxDatasets: Infinity,
    maxDashboards: Infinity,
    maxStorageBytes: Infinity,
    maxAiRequestsPerDay: Infinity,
    canExport: true,
  },
};

// In-memory daily AI usage counter: Map<`${userId}_${YYYY-MM-DD}`, number>
const aiUsageMap = new Map();

function getTodayKey(userId) {
  const today = new Date().toISOString().slice(0, 10);
  return `${userId}_${today}`;
}

export async function getUserEntitlements(userId) {
  const result = await query(
    'SELECT id, email, plan, role, storage_used_bytes FROM users WHERE id = $1',
    [userId]
  );
  if (result.rows.length === 0) return null;

  const user = result.rows[0];
  const isMaster =
    user.role === 'master' ||
    (user.email && user.email.toLowerCase() === MASTER_EMAIL);

  const effectiveTier = isMaster ? 'master' : user.plan === 'pro' ? 'pro' : 'basic';

  return {
    user,
    isMaster,
    isPro: isMaster || user.plan === 'pro',
    tier: effectiveTier,
    limits: PLAN_LIMITS[effectiveTier],
  };
}

export const checkDatasetLimit = async (req, res, next) => {
  try {
    const ent = await getUserEntitlements(req.user.id);
    if (!ent) return res.status(401).json({ error: 'User not found' });

    if (ent.isMaster || ent.tier === 'pro') {
      req.entitlements = ent;
      return next();
    }

    const countRes = await query(
      'SELECT COUNT(*)::int AS cnt FROM datasets WHERE owner_id = $1',
      [req.user.id]
    );
    const currentCount = countRes.rows[0]?.cnt || 0;

    if (currentCount >= ent.limits.maxDatasets) {
      return res.status(403).json({
        error: `Free plan limit reached: maximum ${ent.limits.maxDatasets} datasets allowed. Upgrade to Pro for unlimited datasets.`,
        code: 'PLAN_LIMIT_DATASETS',
      });
    }

    req.entitlements = ent;
    next();
  } catch (err) {
    console.error('Dataset limit check error:', err);
    res.status(500).json({ error: 'Failed to verify plan limits' });
  }
};

export const checkDashboardLimit = async (req, res, next) => {
  try {
    const ent = await getUserEntitlements(req.user.id);
    if (!ent) return res.status(401).json({ error: 'User not found' });

    if (ent.isMaster || ent.tier === 'pro') {
      req.entitlements = ent;
      return next();
    }

    const countRes = await query(
      'SELECT COUNT(*)::int AS cnt FROM dashboards WHERE owner_id = $1',
      [req.user.id]
    );
    const currentCount = countRes.rows[0]?.cnt || 0;

    if (currentCount >= ent.limits.maxDashboards) {
      return res.status(403).json({
        error: `Free plan limit reached: maximum ${ent.limits.maxDashboards} dashboards allowed. Upgrade to Pro for unlimited dashboards.`,
        code: 'PLAN_LIMIT_DASHBOARDS',
      });
    }

    req.entitlements = ent;
    next();
  } catch (err) {
    console.error('Dashboard limit check error:', err);
    res.status(500).json({ error: 'Failed to verify plan limits' });
  }
};

export const checkAiLimit = async (req, res, next) => {
  try {
    const ent = await getUserEntitlements(req.user.id);
    if (!ent) return res.status(401).json({ error: 'User not found' });

    if (ent.isMaster || ent.tier === 'pro') {
      req.entitlements = ent;
      return next();
    }

    const key = getTodayKey(req.user.id);
    const used = aiUsageMap.get(key) || 0;

    if (used >= ent.limits.maxAiRequestsPerDay) {
      return res.status(403).json({
        error: `Daily AI limit reached (${ent.limits.maxAiRequestsPerDay} requests/day on Free plan). Upgrade to Pro for unlimited AI insights.`,
        code: 'PLAN_LIMIT_AI',
      });
    }

    aiUsageMap.set(key, used + 1);
    req.entitlements = ent;
    next();
  } catch (err) {
    console.error('AI limit check error:', err);
    res.status(500).json({ error: 'Failed to verify AI limits' });
  }
};
