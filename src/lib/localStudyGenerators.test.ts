import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLocalEnhancedNotes, buildLocalMindMap } from './localStudyGenerators';
import { DailyQuotaGuard } from './serverUtils';

describe('zero-cost limits and local fallbacks', () => {
  it('DailyQuotaGuard enforces per-IP and global daily limits and resets on UTC rollover', () => {
    const guard = new DailyQuotaGuard(3, 2);
    const day1 = Date.parse('2026-12-29T10:00:00.000Z');
    const day2 = Date.parse('2026-12-30T00:01:00.000Z');

    assert.equal(guard.check('1.1.1.1', day1).allowed, true);
    assert.equal(guard.check('1.1.1.1', day1).allowed, true);
    const ipBlocked = guard.check('1.1.1.1', day1);
    assert.equal(ipBlocked.allowed, false);
    assert.equal(ipBlocked.reason, 'ip');

    assert.equal(guard.check('2.2.2.2', day1).allowed, true);
    const globalBlocked = guard.check('3.3.3.3', day1);
    assert.equal(globalBlocked.allowed, false);
    assert.equal(globalBlocked.reason, 'global');

    // Next UTC day resets both counters
    assert.equal(guard.check('1.1.1.1', day2).allowed, true);
  });

  it('buildLocalMindMap produces structured branches without server calls', () => {
    const map = buildLocalMindMap(
      'Photosynthesis',
      'Photosynthesis converts light energy into glucose inside chloroplasts. Chlorophyll absorbs blue and red light in thylakoid membranes. The Calvin cycle fixes carbon dioxide in the stroma to build sugars.',
      'exam-prep',
    );
    assert.equal(map.rootTitle, 'Photosynthesis');
    assert.ok(map.branches.length >= 2);
    assert.ok(map.branches[0]?.children.length >= 1);
  });

  it('buildLocalEnhancedNotes formats Markdown headings and bullets locally', () => {
    const result = buildLocalEnhancedNotes(
      'Cell Respiration',
      'Glycolysis breaks glucose into pyruvate in the cytoplasm. The citric acid cycle produces NADH and FADH2 in the mitochondrial matrix. Oxidative phosphorylation generates most ATP across the inner membrane.',
      'exam-notes',
    );
    assert.match(result.editedText, /^# Cell Respiration/m);
    assert.match(result.editedText, /## High-Yield Key Terms/);
    assert.match(result.editedText, /## Core Takeaways/);
    assert.match(result.summary, /zero cloud API usage/i);
  });
});
