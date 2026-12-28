import test from 'node:test';
import assert from 'node:assert/strict';
import { clampScrollProgress, sampleStudentStoryPose } from './studentStory.ts';

test('sampleStudentStoryPose starts standing confused with visible question mark at t=0', () => {
  const s1 = sampleStudentStoryPose(0);
  assert.equal(s1.stageIndex, 0);
  assert.equal(s1.questionOpacity, 1);
  assert.equal(s1.chairOpacity, 0);
  assert.equal(s1.deskOpacity, 0);
  assert.equal(s1.thumbUpFactor, 0);
  assert.ok(s1.browFurrow > 0.8);
});

test('sampleStudentStoryPose seats student holding PDF and notes in stage 2', () => {
  const s2 = sampleStudentStoryPose(0.34);
  assert.equal(s2.stageIndex, 1);
  assert.equal(s2.chairOpacity, 1);
  assert.equal(s2.notesOpacity, 1);
  assert.equal(s2.notesInHands, 1);
  assert.ok(s2.leftHipX < -1.0 && s2.leftKneeX > 1.0);
  assert.ok(s2.questionOpacity > 0.5);
});

test('sampleStudentStoryPose places student at laptop searching StudySage in stage 3', () => {
  const s3 = sampleStudentStoryPose(0.68);
  assert.equal(s3.stageIndex, 2);
  assert.equal(s3.deskOpacity, 1);
  assert.equal(s3.laptopOpenAngle, 1);
  assert.equal(s3.notesInHands, 0);
  assert.equal(s3.questionOpacity, 0);
});

test('sampleStudentStoryPose finishes happy with thumbs up at t=1 and is strictly reversible', () => {
  const s4 = sampleStudentStoryPose(1);
  assert.equal(s4.stageIndex, 3);
  assert.equal(s4.thumbUpFactor, 1);
  assert.equal(s4.smileAmount, 1);
  assert.equal(s4.celebrationFactor, 1);

  // Reversibility check: evaluating same scroll value yields identical pose
  const forwardMid = sampleStudentStoryPose(0.5);
  const reversedMid = sampleStudentStoryPose(0.5);
  assert.deepEqual(forwardMid, reversedMid);
  assert.equal(clampScrollProgress(-0.5), 0);
  assert.equal(clampScrollProgress(1.8), 1);
});
