import { Suspense, lazy, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ChevronUp,
  Cloud,
  FileDown,
  Flame,
  Layers,
  Lock,
  MessageSquare,
  Moon,
  Sun,
} from 'lucide-react';
import { formatRelativeDate } from '../lib/rag';
import { clampScrollProgress } from '../lib/studentStory';
import type { AppFeedback } from '../types';
import type { LegalDocType } from './LegalDocumentView';

const StudentStoryCanvas = lazy(() =>
  import('./StudentStoryCanvas').then((m) => ({ default: m.StudentStoryCanvas })),
);

interface HomePageProps {
  isAuthenticated: boolean;
  onSignIn?: () => void;
  isSigningIn?: boolean;
  authError?: string | null;
  onOpenWorkspace?: () => void;
  onOpenNotes?: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  feedbackList: AppFeedback[];
  onSubmitFeedback: (
    category: AppFeedback['category'],
    comment: string,
    email?: string,
  ) => void;
  onOpenLegal?: (doc: LegalDocType) => void;
}

interface StoryChapter {
  index: string;
  navLabel: string;
  kicker: string;
  title: string;
  body: string;
  detail: string;
  targetProgress: number;
}

const STORY_CHAPTERS: StoryChapter[] = [
  {
    index: '01',
    navLabel: '01. Exam Confusion',
    kicker: 'Exam week reality',
    title: 'Confused when exam days arrive?',
    body: 'Midterms and finals hit with ten chapters to revise, half-remembered definitions, and zero clarity on what actually matters.',
    detail:
      'Students spend hours rereading highlights without knowing whether they truly understand the core concepts or where key answers hide.',
    targetProgress: 0,
  },
  {
    index: '02',
    navLabel: '02. PDFs & Notes',
    kicker: 'Drowning in pages',
    title: 'Holding stacks of PDFs and scattered notes still leaves questions.',
    body: 'Even sitting down with thick 80-page PDFs, lecture slides, and handwritten notebooks makes finding one exact proof or formula exhausting.',
    detail:
      'Keyword search misses conceptual links, and generic chatbots invent confident-sounding answers instead of sticking to your syllabus.',
    targetProgress: 0.34,
  },
  {
    index: '03',
    navLabel: '03. Searching StudySage',
    kicker: 'Finding the workspace',
    title: 'Open StudySage on your laptop and connect every source.',
    body: 'Import PDFs, Markdown, Google Drive docs, arXiv papers, Wikipedia, or YouTube captions in seconds and search across your own library.',
    detail:
      'Hybrid cosine + BM25 retrieval surfaces the exact page-cited passages, builds Cornell study sheets, and auto-generates 3D memory cards.',
    targetProgress: 0.68,
  },
  {
    index: '04',
    navLabel: '04. Exam Ready',
    kicker: 'Confident recall',
    title: 'Verified answers, mastered flashcards, and steady daily streaks.',
    body: 'Drill weak spots with SM-2 spaced repetition, track your daily GitHub-style study dots, and export clean Q&A PDFs right before exam morning.',
    detail:
      'Stay private offline with Extractive quotes or local Ollama, or synthesize cited explanations with Gemini and Groq.',
    targetProgress: 1,
  },
];

export function HomePage({
  isAuthenticated,
  onSignIn,
  isSigningIn = false,
  authError = null,
  onOpenWorkspace,
  onOpenNotes,
  theme = 'light',
  onToggleTheme,
  feedbackList,
  onSubmitFeedback,
  onOpenLegal,
}: HomePageProps) {
  const storyTrackRef = useRef<HTMLDivElement | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [category, setCategory] = useState<AppFeedback['category']>('answer-quality');
  const [replyEmail, setReplyEmail] = useState('');
  const [comment, setComment] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);

  const handleFeedbackSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = replyEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFeedbackError('Enter a valid email address or leave it blank.');
      return;
    }
    const trimmed = comment.trim();
    if (!trimmed) {
      setFeedbackError('Write a brief comment before submitting.');
      return;
    }
    onSubmitFeedback(category, trimmed, trimmedEmail || undefined);
    setReplyEmail('');
    setComment('');
    setFeedbackError('');
    setFeedbackSent(true);
  };

  useEffect(() => {
    const updateProgress = () => {
      const el = storyTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const scrolledInside = -rect.top;
      setScrollProgress(clampScrollProgress(scrolledInside / totalScrollable));
    };

    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, []);

  const activeChapterIdx =
    scrollProgress < 0.2 ? 0 : scrollProgress < 0.52 ? 1 : scrollProgress < 0.84 ? 2 : 3;

  const jumpToChapter = (chapterIndex: number) => {
    const targetChapter = STORY_CHAPTERS[chapterIndex];
    const el = storyTrackRef.current;
    if (!targetChapter || !el) return;
    const trackTop = el.getBoundingClientRect().top + window.scrollY;
    const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight);
    const destY = trackTop + targetChapter.targetProgress * totalScrollable;
    window.scrollTo({ top: Math.max(0, destY), behavior: 'smooth' });
  };

  const renderGoogleSignInButton = () => (
    <button
      type="button"
      onClick={onSignIn}
      disabled={isSigningIn}
      className="gsi-material-button"
    >
      <div className="gsi-material-button-state" />
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="block"
            aria-hidden="true"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">
          {isSigningIn ? 'Signing in with Google...' : 'Sign in with Google'}
        </span>
        <span className="hidden">Sign in with Google</span>
      </div>
    </button>
  );

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100">
      {/* Standalone Top Bar when signed out; signed-in mode renders TopBar above */}
      {!isAuthenticated && (
        <header className="sticky top-0 z-30 border-b border-white/15 bg-[#070B16]/60 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
            <a
              href="#top"
              className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap font-display text-xl font-semibold tracking-tight text-white"
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="shrink-0 text-[#2DD4BF]"
              >
                <rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" />
                <path
                  d="M7.5 8.5h4.2c1.1 0 1.8.6 1.8 1.6v6.4c0-.6-.7-1.1-1.6-1.1H7.5V8.5Z"
                  fill="#050811"
                />
                <path
                  d="M16.5 8.5h-2.1c-.4 0-.7.2-.9.5v7.5c.2-.5.8-1.1 1.6-1.1h1.4V8.5Z"
                  fill="#050811"
                  fillOpacity="0.72"
                />
              </svg>
              <span>StudySage</span>
            </a>

            <nav aria-label="Story chapters" className="hidden items-center gap-2 md:flex">
              {STORY_CHAPTERS.map((chap, idx) => (
                <button
                  key={chap.index}
                  type="button"
                  onClick={() => jumpToChapter(idx)}
                  className={`thick-glass-btn-cosmic inline-flex h-9 shrink-0 items-center rounded-xl px-3.5 text-xs font-semibold whitespace-nowrap ${
                    activeChapterIdx === idx
                      ? 'thick-glass-btn-cosmic-active'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  {chap.navLabel}
                </button>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-2.5">
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Switch workspace to light theme' : 'Switch workspace to dark reading theme'}
                  className="thick-glass-btn-cosmic inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-200 hover:text-white"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="thick-glass-btn-cosmic thick-glass-btn-cosmic-active inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
              >
                <span>{isSigningIn ? 'Signing in...' : 'Sign in'}</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* 4-Stage Reversible 3D Student Scrollytelling Track */}
      <div id="top" ref={storyTrackRef} className="relative">
        {/* Sticky 3D Galaxy + Articulated Student Viewport */}
        <div className="sticky top-16 h-[calc(100vh-4rem)] w-full overflow-hidden">
          <Suspense
            fallback={
              <div
                aria-hidden="true"
                className="h-full w-full bg-[#050811]"
                style={{
                  background:
                    'radial-gradient(ellipse 60% 55% at 68% 45%, rgba(45, 212, 191, 0.16), transparent 65%), radial-gradient(ellipse 50% 45% at 28% 70%, rgba(99, 102, 241, 0.14), transparent 70%), linear-gradient(180deg, #050811 0%, #091021 100%)',
                }}
              />
            }
          >
            <StudentStoryCanvas scrollProgress={scrollProgress} />
          </Suspense>

          {/* Ultra-light contrast scrim on desktop left; clear on mobile so the 3D student shows cleanly behind glass cards */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#050811]/20 sm:bg-gradient-to-r sm:from-[#050811]/40 sm:via-[#050811]/12 sm:to-transparent"
          />
        </div>

        {/* Scrolling Narrative Chapters Over Track */}
        <div className="pointer-events-none relative z-10 -mt-[calc(100vh-4rem)]">
          {STORY_CHAPTERS.map((chapter, idx) => (
            <section
              key={chapter.index}
              className="mx-auto flex min-h-[86vh] max-w-[1360px] items-end px-4 pb-10 pt-28 sm:items-center sm:px-6 sm:pb-24 sm:pt-0 lg:px-8"
            >
              <div className="ios-glass-card pointer-events-auto w-full max-w-lg rounded-[26px] p-5 sm:p-8">
                <div className="flex items-center justify-between gap-3 font-mono text-xs text-[#7CF5E3] [text-shadow:0_1px_2px_rgba(0,0,0,0.65)]">
                  <span>Chapter {chapter.index} · {chapter.kicker}</span>
                  <span className="text-slate-200/80 tabular-nums">{chapter.index} / 04</span>
                </div>

                {idx === 0 ? (
                  <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-white [text-shadow:0_2px_8px_rgba(0,0,0,0.6)] sm:text-[40px] sm:leading-[1.1]">
                    {chapter.title}
                  </h1>
                ) : (
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-white [text-shadow:0_2px_8px_rgba(0,0,0,0.6)] sm:text-4xl sm:leading-[1.12]">
                    {chapter.title}
                  </h2>
                )}

                <p className="mt-3 text-sm leading-relaxed text-slate-50 [text-shadow:0_1px_3px_rgba(0,0,0,0.65)] sm:mt-4 sm:text-base">
                  {chapter.body}
                </p>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-200/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.65)] sm:mt-3 sm:text-sm">
                  {chapter.detail}
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-3 sm:mt-6">
                  {idx === 0 && (
                    <>
                      {isAuthenticated ? (
                        <button
                          type="button"
                          onClick={onOpenWorkspace}
                          className="thick-glass-btn-cosmic thick-glass-btn-cosmic-active inline-flex h-[42px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold"
                        >
                          <span>Open Ask workspace</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
                        renderGoogleSignInButton()
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToChapter(1)}
                        className="thick-glass-btn-cosmic inline-flex h-[42px] items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white"
                      >
                        <span>Scroll story</span>
                        <ArrowDown className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                      </button>
                    </>
                  )}

                  {idx === 1 && (
                    <button
                      type="button"
                      onClick={() => jumpToChapter(2)}
                      className="thick-glass-btn-cosmic inline-flex h-[42px] items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white"
                    >
                      <span>See how he solves it</span>
                      <ArrowDown className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                    </button>
                  )}

                  {idx === 2 && (
                    <>
                      {isAuthenticated && onOpenNotes && (
                        <button
                          type="button"
                          onClick={onOpenNotes}
                          className="thick-glass-btn-cosmic thick-glass-btn-cosmic-active inline-flex h-[42px] items-center gap-2 rounded-2xl px-4 text-sm font-semibold"
                        >
                          <Cloud className="h-4 w-4" aria-hidden="true" />
                          <span>Open Drive &amp; URL Importer</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToChapter(3)}
                        className="thick-glass-btn-cosmic inline-flex h-[42px] items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white"
                      >
                        <span>See the result</span>
                        <ArrowDown className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                      </button>
                    </>
                  )}

                  {idx === 3 && (
                    <>
                      {isAuthenticated ? (
                        <button
                          type="button"
                          onClick={onOpenWorkspace}
                          className="thick-glass-btn-cosmic thick-glass-btn-cosmic-active inline-flex h-[42px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold"
                        >
                          <span>Start studying now</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
                        renderGoogleSignInButton()
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToChapter(0)}
                        className="thick-glass-btn-cosmic inline-flex h-[42px] items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold text-white"
                      >
                        <ChevronUp className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                        <span>Replay upward</span>
                      </button>
                    </>
                  )}
                </div>

                {idx === 0 && !isAuthenticated && onOpenLegal && (
                  <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                    By signing in, you agree to our{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegal('terms')}
                      className="text-slate-200 underline decoration-white/30 underline-offset-2 transition-colors hover:text-[#5EEAD4]"
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegal('privacy')}
                      className="text-slate-200 underline decoration-white/30 underline-offset-2 transition-colors hover:text-[#5EEAD4]"
                    >
                      Privacy Policy
                    </button>
                    .
                  </p>
                )}

                {idx === 0 && authError && (
                  <p
                    role="alert"
                    className="mt-4 rounded-lg border border-red-400/40 bg-red-950/85 px-3.5 py-2.5 text-xs font-medium text-red-200"
                  >
                    {authError}
                  </p>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>

      {/* Compact StudySage Summary Strip Below the 4-Stage Story */}
      <section className="border-t border-white/10 bg-[#070B16] py-14">
        <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-6 px-4 sm:grid-cols-2 lg:grid-cols-4 sm:px-6 lg:px-8">
          <div className="ios-glass-card rounded-2xl p-5">
            <Cloud className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Drive &amp; online sources</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
              Import Google Docs, Slides, PDFs, arXiv papers, Wikipedia, GitHub Markdown, and
              YouTube captions.
            </p>
          </div>
          <div className="ios-glass-card rounded-2xl p-5">
            <Layers className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Interactive 3D memory cards</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
              Flip cards in 3D, auto-extract concepts from any document, play timed Match rounds, or
              export Anki CSV.
            </p>
          </div>
          <div className="ios-glass-card rounded-2xl p-5">
            <Flame className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">GitHub-style streak map</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
              Track daily revision dots across months, review with SM-2 intervals, and focus with a
              built-in Pomodoro timer.
            </p>
          </div>
          <div className="ios-glass-card rounded-2xl p-5">
            <Lock className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Honest citations &amp; PDF export</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
              Every answer links to its page passage or refuses honestly—and exports cleanly to a
              formatted Q&amp;A PDF.
            </p>
          </div>
        </div>
      </section>

      {/* In-app feedback */}
      <section className="border-t border-white/10 bg-[#050811] py-14">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="ios-glass-card grid grid-cols-1 gap-8 rounded-[26px] p-6 sm:p-8 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 text-[#5EEAD4]">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono text-xs font-medium uppercase tracking-wider">
                  Feedback
                </span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-white">
                In-app feedback
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Stored locally in your browser rather than sent to a third-party form. Share what
                helped during revision or what feels off.
              </p>
            </div>

            <div className="lg:col-span-7">
              <form onSubmit={handleFeedbackSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="fb-category" className="mb-1.5 block text-xs font-medium text-slate-200">
                      Category
                    </label>
                    <select
                      id="fb-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as AppFeedback['category'])}
                      className="w-full rounded-lg border border-white/15 bg-[#070B16] px-3 py-2 text-sm text-white focus:border-[#2DD4BF] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25"
                    >
                      <option value="answer-quality">Answer quality &amp; citations</option>
                      <option value="missing-feature">Missing feature</option>
                      <option value="bug">Bug report</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="fb-email" className="mb-1.5 block text-xs font-medium text-slate-200">
                      Email for reply (optional)
                    </label>
                    <input
                      id="fb-email"
                      type="email"
                      value={replyEmail}
                      onChange={(e) => {
                        setReplyEmail(e.target.value);
                        if (feedbackError) setFeedbackError('');
                        if (feedbackSent) setFeedbackSent(false);
                      }}
                      placeholder="you@example.com"
                      autoComplete="email"
                      className="w-full rounded-lg border border-white/15 bg-[#070B16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#2DD4BF] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="fb-comment" className="mb-1.5 block text-xs font-medium text-slate-200">
                    Comment
                  </label>
                  <textarea
                    id="fb-comment"
                    rows={3}
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      if (feedbackError) setFeedbackError('');
                      if (feedbackSent) setFeedbackSent(false);
                    }}
                    placeholder="Share what worked or what felt off..."
                    className="w-full resize-none rounded-lg border border-white/15 bg-[#070B16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#2DD4BF] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25"
                  />
                </div>

                {feedbackError && (
                  <p role="alert" className="text-xs font-medium text-red-300">
                    {feedbackError}
                  </p>
                )}
                {feedbackSent && (
                  <p
                    role="status"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Feedback saved locally.
                  </p>
                )}

                <div>
                  <button
                    type="submit"
                    className="thick-glass-btn-cosmic thick-glass-btn-cosmic-active rounded-2xl px-5 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF]"
                  >
                    Save feedback
                  </button>
                </div>
              </form>

              {feedbackList.length > 0 && (
                <ul className="mt-6 divide-y divide-white/10 border-t border-white/10">
                  {feedbackList.map((entry) => (
                    <li key={entry.id} className="py-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                        <span className="font-medium capitalize text-slate-200">
                          {entry.category.replace('-', ' ')}
                          {entry.email ? (
                            <span className="font-normal normal-case text-slate-400">
                              {' '}
                              · Reply to {entry.email}
                            </span>
                          ) : null}
                        </span>
                        <span className="tabular-nums">{formatRelativeDate(entry.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-300">{entry.comment}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#050811] py-6">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-slate-400 sm:px-6 lg:px-8">
          <span>StudySage · Citation-grounded student workspace</span>
          <div className="flex flex-wrap items-center gap-4">
            {onOpenLegal ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="transition-colors hover:text-[#5EEAD4]"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="transition-colors hover:text-[#5EEAD4]"
                >
                  Terms of Service
                </button>
              </>
            ) : (
              <>
                <a href="/privacy" className="transition-colors hover:text-[#5EEAD4]">
                  Privacy Policy
                </a>
                <a href="/terms" className="transition-colors hover:text-[#5EEAD4]">
                  Terms of Service
                </a>
              </>
            )}
            <span className="inline-flex items-center gap-1.5">
              <FileDown className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
              <span>Free &amp; open-source stack · MIT License</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
