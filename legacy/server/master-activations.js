export function hasActiveMasterActivation(database, userId) {
  return Boolean(database.prepare(`
    SELECT 1 AS active
    FROM master_activations
    WHERE redeemed_by_user_id = ?
      AND redeemed_at IS NOT NULL
      AND revoked_at IS NULL
    LIMIT 1
  `).get(userId));
}
