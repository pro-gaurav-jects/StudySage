import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ChevronUp,
  Cloud,
  FileDown,
  Flame,
  Layers,
  Lock,
  Moon,
  Sun,
} from 'lucide-react';
import { clampScrollProgress } from '../lib/studentStory';
import { StudentStoryCanvas } from './StudentStoryCanvas';

interface HomePageProps {
  isAuthenticated: boolean;
  onSignIn?: () => void;
  isSigningIn?: boolean;
  authError?: string | null;
  onOpenWorkspace?: () => void;
  onOpenNotes?: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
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
}: HomePageProps) {
  const storyTrackRef = useRef<HTMLDivElement | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);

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
            style={{ display: 'block' }}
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
        <span style={{ display: 'none' }}>Sign in with Google</span>
      </div>
    </button>
  );

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100">
      {/* Standalone Top Bar when signed out; signed-in mode renders TopBar above */}
      {!isAuthenticated && (
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070B16]/95">
          <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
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

            <nav aria-label="Story chapters" className="hidden items-center gap-6 md:flex">
              {STORY_CHAPTERS.map((chap, idx) => (
                <button
                  key={chap.index}
                  type="button"
                  onClick={() => jumpToChapter(idx)}
                  className={`shrink-0 whitespace-nowrap text-sm font-medium transition-colors ${
                    activeChapterIdx === idx
                      ? 'text-[#5EEAD4]'
                      : 'text-slate-300 hover:text-white'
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
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-[#0E1528] text-slate-200 transition-colors hover:border-white/30 hover:text-white"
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
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#2DD4BF] px-4 py-2 text-sm font-semibold text-[#050811] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60"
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
          <StudentStoryCanvas scrollProgress={scrollProgress} />

          {/* Contrast scrim over left narrative side so text stays crisp on all screen widths */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050811]/92 via-[#050811]/60 to-transparent"
          />
        </div>

        {/* Scrolling Narrative Chapters Over Track */}
        <div className="pointer-events-none relative z-10 -mt-[calc(100vh-4rem)]">
          {STORY_CHAPTERS.map((chapter, idx) => (
            <section
              key={chapter.index}
              className="mx-auto flex min-h-[86vh] max-w-[1360px] items-start px-4 pb-24 pt-12 sm:items-center sm:px-6 sm:pt-0 lg:px-8"
            >
              <div className="pointer-events-auto max-w-lg rounded-2xl border border-white/12 bg-[#080E1C]/90 p-6 shadow-xl sm:p-8">
                <div className="flex items-center justify-between gap-3 font-mono text-xs text-[#5EEAD4]">
                  <span>Chapter {chapter.index} · {chapter.kicker}</span>
                  <span className="text-slate-400 tabular-nums">{chapter.index} / 04</span>
                </div>

                {idx === 0 ? (
                  <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-white sm:text-[40px] sm:leading-[1.1]">
                    {chapter.title}
                  </h1>
                ) : (
                  <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl sm:leading-[1.12]">
                    {chapter.title}
                  </h2>
                )}

                <p className="mt-4 text-base leading-relaxed text-slate-200">{chapter.body}</p>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">{chapter.detail}</p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {idx === 0 && (
                    <>
                      {isAuthenticated ? (
                        <button
                          type="button"
                          onClick={onOpenWorkspace}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 py-2.5 text-sm font-semibold text-[#050811] hover:bg-[#5EEAD4]"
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
                        className="inline-flex h-[42px] items-center gap-2 rounded-full border border-white/20 bg-[#0D1528] px-4 text-sm font-medium text-slate-100 hover:border-white/40"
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
                      className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#0D1528] px-4 py-2 text-sm font-medium text-white hover:border-[#2DD4BF]/50"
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
                          className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4BF] px-4 py-2 text-sm font-semibold text-[#050811] hover:bg-[#5EEAD4]"
                        >
                          <Cloud className="h-4 w-4" aria-hidden="true" />
                          <span>Open Drive &amp; URL Importer</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToChapter(3)}
                        className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#0D1528] px-4 py-2 text-sm font-medium text-white hover:border-[#2DD4BF]/50"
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
                          className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 py-2.5 text-sm font-semibold text-[#050811] hover:bg-[#5EEAD4]"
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
                        className="inline-flex h-[42px] items-center gap-1.5 rounded-full border border-white/20 bg-[#0D1528] px-4 text-sm font-medium text-slate-200 hover:border-white/40"
                      >
                        <ChevronUp className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                        <span>Replay upward</span>
                      </button>
                    </>
                  )}
                </div>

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
          <div className="rounded-xl border border-white/10 bg-[#0C1222] p-5">
            <Cloud className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Drive &amp; online sources</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Import Google Docs, Slides, PDFs, arXiv papers, Wikipedia, GitHub Markdown, and
              YouTube captions.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0C1222] p-5">
            <Layers className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Interactive 3D memory cards</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Flip cards in 3D, auto-extract concepts from any document, play timed Match rounds, or
              export Anki CSV.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0C1222] p-5">
            <Flame className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">GitHub-style streak map</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Track daily revision dots across months, review with SM-2 intervals, and focus with a
              built-in Pomodoro timer.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0C1222] p-5">
            <Lock className="h-5 w-5 text-[#5EEAD4]" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-white">Honest citations &amp; PDF export</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Every answer links to its page passage or refuses honestly—and exports cleanly to a
              formatted Q&amp;A PDF.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#050811] py-6">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-slate-400 sm:px-6 lg:px-8">
          <span>StudySage · Citation-grounded student workspace</span>
          <span className="inline-flex items-center gap-1.5">
            <FileDown className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
            <span>Free &amp; open-source stack · MIT License</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
