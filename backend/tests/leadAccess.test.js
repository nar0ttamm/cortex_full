const test = require('node:test');
const assert = require('node:assert/strict');
const { seesAllLeads, canViewLead, hierarchyVisibilitySql } = require('../services/leadAccess');

test('admins and managers see the workspace; executives do not', () => {
  assert.equal(seesAllLeads('admin'), true);
  assert.equal(seesAllLeads('manager'), true);
  assert.equal(seesAllLeads('executive'), false);
  assert.equal(seesAllLeads(undefined), false);
});

test('an executive sees an unassigned lead and their own lead', () => {
  assert.equal(canViewLead('executive', { assigned_to: null }, 'p1'), true);
  assert.equal(canViewLead('executive', { assigned_to: 'p1' }, 'p1'), true);
  assert.equal(canViewLead('executive', { assigned_to: 'p2' }, 'p1'), false);
  assert.equal(canViewLead('admin', { assigned_to: 'p2' }, 'p1'), true);
});

test('admin conversion SQL has no extra filter', () => {
  assert.equal(hierarchyVisibilitySql('l', 'admin', 2).sql, '');
});

test('a manager with no project rows still sees every lead', () => {
  const sql = hierarchyVisibilitySql('l', 'manager', 2).sql;
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM project_managers/);
});

test('an executive in a workspace with project managers cannot see a lead that has no project', () => {
  const sql = hierarchyVisibilitySql('l', 'executive', 2).sql;
  assert.match(sql, /project_id IS NOT NULL/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM project_managers/);
});
