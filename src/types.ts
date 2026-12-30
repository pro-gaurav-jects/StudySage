export type DocumentFormat = 'pdf' | 'md' | 'txt' | 'docx' | 'doc' | 'pptx';

export interface DocumentPage {
  pageNumber: number;
  text: string;
}

export interface StudyDocument {
  id: string;
  title: string;
  filename: string;
  format: DocumentFormat;
  pages: DocumentPage[];
  wordCount: number;
  chunkCount: number;
  uploadedAt: string;
  enabled: boolean;
  isSample?: boolean;
}

export interface PassageChunk {
  id: string;
  docId: string;
  docTitle: string;
  filename: string;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  embedding: number[];
}

export interface ScoredPassage extends PassageChunk {
  cosine: number;
  bm25: number;
  score: number;
  citationIndex?: number;
}

export type GroundingStatus = 'grounded' | 'extractive' | 'ungrounded' | 'refused';

export type ProviderId = 'extractive' | 'ollama';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  model: string;
  available: boolean;
  reason?: string;
  dataDestination: string;
  privacyNote: string;
}

export interface AnswerRecord {
  id: string;
  question: string;
  answer: string;
  status: GroundingStatus;
  providerUsed: ProviderId;
  fallbackNotice?: string;
  citations: ScoredPassage[];
  citedIndices: number[];
  thresholdUsed: number;
  createdAt: string;
  rating?: 'up' | 'down';
  latencyMs?: number;
  pinned?: boolean;
}

export interface QuizCard {
  id: string;
  prompt: string;
  answer: string;
  options: string[];
  sourceSentence: string;
  docTitle: string;
  pageNumber: number;
  isCustom?: boolean;
  sourceAnswerId?: string;
}

export interface MemoryCard {
  id: string;
  front: string;
  back: string;
  deck: string;
  hint?: string;
  starred?: boolean;
  createdAt: string;
  sourceDocTitle?: string;
  sourcePage?: number;
  sourceAnswerId?: string;
}

export interface AppFeedback {
  id: string;
  category: 'answer-quality' | 'missing-feature' | 'bug' | 'other';
  email?: string;
  comment: string;
  createdAt: string;
}

export interface DailyUsage {
  date: string;
  uploads: number;
  questions: number;
}

export interface EvalCase {
  id: string;
  question: string;
  expectedDocId: string | null;
  expectedPage: number | null;
  expectedKeyword: string | null;
  description: string;
  isCustom?: boolean;
}

export interface EvalCaseResult extends EvalCase {
  passed: boolean;
  actualStatus: 'cited' | 'refused';
  topDocId: string | null;
  topPage: number | null;
  topScore: number;
  reciprocalRank: number;
}

export interface EvalReport {
  results: EvalCaseResult[];
  passCount: number;
  totalCount: number;
  mrr: number;
  refusalAccuracy: number;
  thresholdUsed: number;
}

export interface ServerMetricsSnapshot {
  requestsTotal: number;
  askRequestsTotal: number;
  askErrorsTotal: number;
  rateLimitedTotal: number;
  avgAskLatencyMs: number;
  uptimeSeconds: number;
  rateLimitPerMinute: number;
}

export interface WorkspaceBackup {
  schemaVersion: 1;
  exportedAt: string;
  documents: StudyDocument[];
  history: AnswerRecord[];
  feedback: AppFeedback[];
  minRelevance: number;
}

export type StudyGroupRole = 'owner' | 'editor' | 'viewer';

export interface StudyGroupMember {
  id: string;
  name: string;
  email: string;
  photoUrl?: string;
  role: StudyGroupRole;
  addedAt: string;
  source: 'google-contacts' | 'google-group' | 'manual';
}

export interface StudyGroupTask {
  id: string;
  title: string;
  assigneeEmail?: string;
  completed: boolean;
  createdAt: string;
}

export interface StudyGroup {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  createdByEmail: string;
  sourceGoogleGroupResourceName?: string;
  members: StudyGroupMember[];
  linkedDocIds: string[];
  tasks: StudyGroupTask[];
}

export interface GroupSharePack {
  schemaVersion: 1;
  kind: 'studysage-group-pack';
  exportedAt: string;
  group: StudyGroup;
  documents: StudyDocument[];
}
