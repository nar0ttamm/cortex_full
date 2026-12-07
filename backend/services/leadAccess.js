/**
 * Exclusive assignment. Admins and managers see every lead in the tenant.
 * Other roles see unassigned leads and leads assigned to their own profile.
 * assigned_to stores user_profiles.id, not the auth user id.
 */

function seesAllLeads(role) {
  return role === 'admin' || role === 'manager';
}

function visibilitySql(alias, role, userParam) {
  if (seesAllLeads(role)) return { sql: '', params: [] };
  return {
    sql: ` AND (${alias}.assigned_to IS NULL OR ${alias}.assigned_to = (SELECT id FROM user_profiles WHERE user_id = $${userParam} AND tenant_id = ${alias}.tenant_id LIMIT 1))`,
    params: [],
  };
}

function canViewLead(role, lead, profileId) {
  if (!lead) return false;
  if (seesAllLeads(role)) return true;
  if (!lead.assigned_to) return true;
  return Boolean(profileId) && String(lead.assigned_to) === String(profileId);
}

/**
 * Admin sees the workspace. A manager with no project assignment still sees
 * every lead. Once project_managers rows exist for them, they see those
 * projects. An executive with no project managers in the workspace keeps the
 * older assigned-or-unassigned rule. Leads with no project stay admin-only
 * only after that workspace has started using project managers.
 */
function hierarchyVisibilitySql(alias, role, userParam) {
  if (seesAllLeads(role) && role === 'admin') return { sql: '', params: [] };
  const profile = `(SELECT id FROM user_profiles WHERE user_id = $${userParam} AND tenant_id = ${alias}.tenant_id LIMIT 1)`;
  if (role === 'manager') {
    return {
      sql: ` AND (
        NOT EXISTS (SELECT 1 FROM project_managers pm WHERE pm.tenant_id = ${alias}.tenant_id AND pm.manager_id = ${profile})
        OR ${alias}.project_id IN (SELECT pm.project_id FROM project_managers pm WHERE pm.tenant_id = ${alias}.tenant_id AND pm.manager_id = ${profile})
        OR ${alias}.assigned_to IN (SELECT up.id FROM user_profiles up WHERE up.tenant_id = ${alias}.tenant_id AND up.manager_id = ${profile})
        OR ${alias}.assigned_to = ${profile}
      )`,
      params: [],
    };
  }
  return {
    sql: ` AND (
      (
        NOT EXISTS (SELECT 1 FROM project_managers pm WHERE pm.tenant_id = ${alias}.tenant_id)
        AND (${alias}.assigned_to IS NULL OR ${alias}.assigned_to = ${profile})
      )
      OR (
        EXISTS (SELECT 1 FROM project_managers pm WHERE pm.tenant_id = ${alias}.tenant_id)
        AND ${alias}.project_id IS NOT NULL
        AND (
          ${alias}.assigned_to = ${profile}
          OR (
            ${alias}.assigned_to IS NULL
            AND ${alias}.project_id IN (
              SELECT pm.project_id FROM project_managers pm
              JOIN user_profiles exec ON exec.user_id = $${userParam} AND exec.tenant_id = ${alias}.tenant_id
              WHERE pm.manager_id = exec.manager_id AND pm.tenant_id = ${alias}.tenant_id
            )
          )
        )
      )
    )`,
    params: [],
  };
}

module.exports = { seesAllLeads, visibilitySql, hierarchyVisibilitySql, canViewLead };
