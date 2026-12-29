import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  FileText,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';

export type LegalDocType = 'privacy' | 'terms';

interface LegalDocumentViewProps {
  activeDoc: LegalDocType;
  onChangeDoc: (doc: LegalDocType) => void;
  onClose: () => void;
  mode?: 'page' | 'modal';
}

interface LegalSection {
  id: string;
  title: string;
}

const EFFECTIVE_DATE = 'December 29, 2026';

const PRIVACY_SECTIONS: LegalSection[] = [
  { id: 'pp-overview', title: '1. Overview' },
  { id: 'pp-storage', title: '2. Data We Collect & Local Storage' },
  { id: 'pp-ai', title: '3. AI Providers & OCR Processing' },
  { id: 'pp-google', title: '4. Google Account, Drive & Contacts Limited Use' },
  { id: 'pp-voice', title: '5. Voice Chat & Microphone Access' },
  { id: 'pp-urls', title: '6. URL Imports & Server Logs' },
  { id: 'pp-rights', title: '7. Export, Deletion & Your Choices' },
  { id: 'pp-security', title: '8. Security, Children & Updates' },
  { id: 'pp-contact', title: '9. Contact' },
];

const TERMS_SECTIONS: LegalSection[] = [
  { id: 'tos-acceptance', title: '1. Acceptance of Terms' },
  { id: 'tos-service', title: '2. Service & AI Limitations' },
  { id: 'tos-accounts', title: '3. Accounts, Google Drive & Contacts' },
  { id: 'tos-content', title: '4. Your Content & Ownership' },
  { id: 'tos-conduct', title: '5. Academic Integrity & Acceptable Use' },
  { id: 'tos-backups', title: '6. Local Storage & Backups' },
  { id: 'tos-limits', title: '7. Quotas & Third-Party Services' },
  { id: 'tos-liability', title: '8. Disclaimers & Liability' },
  { id: 'tos-changes', title: '9. Changes & Contact' },
];

export function LegalDocumentView({
  activeDoc,
  onChangeDoc,
  onClose,
  mode = 'page',
}: LegalDocumentViewProps) {
  const [activeSectionId, setActiveSectionId] = useState<string>(
    activeDoc === 'privacy' ? PRIVACY_SECTIONS[0].id : TERMS_SECTIONS[0].id,
  );

  useEffect(() => {
    setActiveSectionId(
      activeDoc === 'privacy' ? PRIVACY_SECTIONS[0].id : TERMS_SECTIONS[0].id,
    );
  }, [activeDoc]);

  useEffect(() => {
    if (mode !== 'modal') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  const sections = activeDoc === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  const jumpTo = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const innerContent = (
    <div
      className={
        mode === 'modal'
          ? 'relative flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl'
          : 'mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-8 sm:px-6 lg:px-8'
      }
    >
      {/* Header */}
      <header
        className={`flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5 ${
          mode === 'modal' ? 'shrink-0 px-6 pt-5' : ''
        }`}
      >
        <div className="flex items-center gap-3">
          {mode === 'page' && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to StudySage</span>
            </button>
          )}
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              {activeDoc === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
            </h1>
            <p className="mt-0.5 text-xs text-ink-muted">
              StudySage · Effective {EFFECTIVE_DATE}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Legal document"
            className="inline-flex rounded-lg border border-line bg-surface-subtle p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeDoc === 'privacy'}
              onClick={() => onChangeDoc('privacy')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeDoc === 'privacy'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Privacy Policy</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeDoc === 'terms'}
              onClick={() => onChangeDoc('terms')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeDoc === 'terms'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Terms of Service</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            title="Print or save as PDF"
            className="hidden items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink sm:inline-flex print:hidden"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Print</span>
          </button>

          {mode === 'modal' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close legal document"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      <div
        className={`grid flex-1 grid-cols-1 gap-8 py-6 lg:grid-cols-12 ${
          mode === 'modal' ? 'overflow-y-auto px-6' : ''
        }`}
      >
        {/* Table of contents */}
        <aside className="lg:col-span-3 print:hidden">
          <nav
            aria-label="Document sections"
            className="lg:sticky lg:top-6 space-y-1"
          >
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Contents
            </p>
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => jumpTo(section.id)}
                className={`block w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                  activeSectionId === section.id
                    ? 'bg-accent-soft font-medium text-accent'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                {section.title}
              </button>
            ))}
          </nav>
        </aside>

        {/* Document Prose */}
        <article className="space-y-8 text-sm leading-relaxed text-ink-secondary lg:col-span-9">
          {activeDoc === 'privacy' ? <PrivacyPolicyContent /> : <TermsOfServiceContent />}
        </article>
      </div>
    </div>
  );

  if (mode === 'modal') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeDoc === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {innerContent}
      </div>
    );
  }

  return <div className="min-h-screen bg-canvas text-ink">{innerContent}</div>;
}

function PrivacyPolicyContent() {
  return (
    <>
      <div className="rounded-xl border border-line bg-surface-subtle p-4 text-xs leading-relaxed text-ink-secondary">
        <strong className="font-semibold text-ink">Plain-language summary:</strong> Your study
        notes, flashcards, mind maps, Q&amp;A history, and study streaks stay in your browser and
        optionally sync to your own personal Google Drive app folder—never to a shared database or
        advertiser. StudySage makes zero server-side calls to paid Gemini, Groq, or OpenAI APIs.
      </div>

      <section id="pp-overview" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">1. Overview</h2>
        <p>
          This Privacy Policy explains how StudySage (&ldquo;we,&rdquo; &ldquo;us,&rdquo; or
          &ldquo;the Service&rdquo;) collects, uses, stores, and protects information when you use
          our web application to upload study materials, ask questions with citations, generate
          flashcards, quizzes, and mind maps, track study streaks, and optionally use voice chat or
          Google Drive import.
        </p>
      </section>

      <section id="pp-storage" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          2. Data We Collect &amp; Local Storage
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-ink">Local browser workspace:</strong> Your uploaded notes and
            extracted PDF text, Q&amp;A history, answer ratings, flashcards, spaced-repetition
            schedules, mind maps, feedback comments, UI preferences, and foreground study-hour
            streaks are saved directly in your browser&rsquo;s{' '}
            <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs text-ink">
              localStorage
            </code>
            . This data is not automatically synced to a central StudySage database.
          </li>
          <li>
            <strong className="text-ink">Account sign-in data:</strong> If you sign in with Google
            via Firebase Authentication, we receive your basic Google profile (display name, email
            address, profile photo URL, and unique account ID) to identify your session inside the
            app.
          </li>
          <li>
            <strong className="text-ink">In-app feedback:</strong> Comments you submit through the
            feedback form are stored locally in your browser rather than sent to an external
            marketing or ticketing platform.
          </li>
        </ul>
      </section>

      <section id="pp-ai" className="scroll-mt-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-ink">
          3. AI Providers &amp; OCR Processing
        </h2>
        <p>
          StudySage processes your notes locally by default and does not send your documents to
          shared server-side Gemini, Groq, or OpenAI API keys:
        </p>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Feature</th>
                <th className="px-3.5 py-2.5 font-semibold">Where Data Goes</th>
                <th className="px-3.5 py-2.5 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="px-3.5 py-2.5 font-medium text-ink">No model (Extractive)</td>
                <td className="px-3.5 py-2.5">Stays in your browser</td>
                <td className="px-3.5 py-2.5">
                  Default mode. Quotes matching passages using local hybrid cosine + BM25 search.
                </td>
              </tr>
              <tr>
                <td className="px-3.5 py-2.5 font-medium text-ink">Browser OCR (Tesseract.js)</td>
                <td className="px-3.5 py-2.5">Stays in your browser</td>
                <td className="px-3.5 py-2.5">
                  Scanned PDFs are rendered and transcribed locally on your device—no server upload.
                </td>
              </tr>
              <tr>
                <td className="px-3.5 py-2.5 font-medium text-ink">Local Ollama (optional)</td>
                <td className="px-3.5 py-2.5">Your local machine</td>
                <td className="px-3.5 py-2.5">
                  Runs free open-source models locally on your own computer.
                </td>
              </tr>
              <tr>
                <td className="px-3.5 py-2.5 font-medium text-ink">Your own Gemini / ChatGPT tab</td>
                <td className="px-3.5 py-2.5">External tab you choose</td>
                <td className="px-3.5 py-2.5">
                  Optional Copy Prompt buttons let you paste prompts into your own signed-in account.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-muted">
          Because note formatting, mind maps, extractive Q&amp;A, and OCR run inside your browser,
          your files are not uploaded to external AI servers by StudySage.
        </p>
      </section>

      <section id="pp-google" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          4. Google Account, Drive &amp; Contacts Limited Use
        </h2>
        <p>
          If you sign in with Google, StudySage requests{' '}
          <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs text-ink">
            drive.appdata
          </code>{' '}
          to store your personal workspace backup (including study groups) inside your own Google
          Drive app folder using your own Drive quota,{' '}
          <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs text-ink">
            drive.readonly
          </code>{' '}
          solely to read files you explicitly choose to import, and{' '}
          <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs text-ink">
            contacts.readonly
          </code>{' '}
          solely to let you browse your Google Contacts and import contact groups when building
          study groups inside the Groups tab.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Your Google OAuth access token is held strictly in browser memory during your active
            session and is never written to{' '}
            <code className="font-mono text-xs text-ink">localStorage</code> or{' '}
            <code className="font-mono text-xs text-ink">sessionStorage</code>.
          </li>
          <li>
            Contact names, email addresses, and contact groups are read directly in your browser and
            are only saved locally (and synced to your personal Google Drive app folder) for
            contacts you explicitly add to a study group. StudySage has no central server database
            and cannot read or email your contacts on your behalf.
          </li>
          <li>
            Optional <strong className="text-ink">Google Workspace</strong> permissions (
            <code className="font-mono text-xs text-ink">calendar.events</code>,{' '}
            <code className="font-mono text-xs text-ink">tasks</code>,{' '}
            <code className="font-mono text-xs text-ink">meetings.space.created</code>,{' '}
            <code className="font-mono text-xs text-ink">chat.spaces.readonly</code>,{' '}
            <code className="font-mono text-xs text-ink">chat.messages.readonly</code>,{' '}
            <code className="font-mono text-xs text-ink">chat.messages.create</code>,{' '}
            <code className="font-mono text-xs text-ink">forms.body</code>,{' '}
            <code className="font-mono text-xs text-ink">forms.responses.readonly</code>, and
            read-only Classroom course, coursework, material, and announcement scopes) are used
            directly from your browser inside the Workspace tab only when you trigger actions.
            Deleting events or tasks, creating invited calendar events, and sending Chat messages
            always require explicit in-app confirmation.
          </li>
          <li>
            StudySage&rsquo;s use and transfer of information received from Google APIs will adhere
            to the{' '}
            <strong className="text-ink">Google API Services User Data Policy</strong>, including
            the Limited Use requirements.
          </li>
          <li>
            We never sell Google Drive, Contacts, or Workspace data, never use it for advertising,
            and never allow humans to read your files, contacts, or messages except as required by
            law or to protect security.
          </li>
        </ul>
      </section>

      <section id="pp-voice" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          5. Voice Chat &amp; Microphone Access
        </h2>
        <p>
          AI Voice Chat uses your browser&rsquo;s built-in Web Speech API for speech-to-text input
          and text-to-speech playback. Your microphone is accessed only after you click the listen
          button. StudySage does not record, upload, or store raw audio files—only the resulting
          text transcript is submitted to your selected answer provider when you send it. Note that
          your browser vendor (such as Google Chrome or Apple Safari) may process microphone audio
          under its own privacy policy.
        </p>
      </section>

      <section id="pp-urls" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          6. URL Imports &amp; Server Logs
        </h2>
        <p>
          When you import a public link (such as an article, arXiv paper, Wikipedia page, GitHub
          Markdown file, or YouTube transcript), our server fetches that resource on your behalf and
          blocks private or local network addresses. To keep the service reliable and prevent abuse,
          our server records minimal operational logs (request ID, route path, HTTP status code,
          duration, and temporary in-memory rate-limit counters) without logging the full text of
          your notes or questions.
        </p>
      </section>

      <section id="pp-rights" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          7. Export, Deletion &amp; Your Choices
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-ink">Export your data:</strong> Download a JSON workspace
            backup, Markdown answers, Q&amp;A PDFs, or Anki-compatible CSV flashcard decks directly
            from the app.
          </li>
          <li>
            <strong className="text-ink">Delete local data:</strong> Remove individual notes,
            answers, or flashcards at any time, or wipe all locally stored StudySage data using the
            delete-all control inside the Notes section (or by clearing your browser site data).
          </li>
          <li>
            <strong className="text-ink">Revoke Google access:</strong> Sign out inside StudySage
            to clear your in-memory session token, or revoke access anytime in your Google Account
            security settings.
          </li>
        </ul>
      </section>

      <section id="pp-security" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          8. Security, Children &amp; Updates
        </h2>
        <p>
          API keys are kept strictly server-side and are never shipped to the browser. We apply
          standard web security headers, input validation, and rate limiting. Because no internet
          service or browser storage mechanism is 100% immune from risk, please avoid storing
          highly sensitive information in the app. StudySage is not directed to children under 13
          without parental or school consent. We may update this Privacy Policy as features evolve
          and will revise the effective date at the top of this page.
        </p>
      </section>

      <section id="pp-contact" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">9. Contact</h2>
        <p>
          If you have questions about this Privacy Policy or want to request assistance with your
          data, contact us at{' '}
          <a
            href="mailto:privacy@studysage.app"
            className="font-medium text-accent underline underline-offset-2"
          >
            privacy@studysage.app
          </a>
          .
        </p>
      </section>
    </>
  );
}

function TermsOfServiceContent() {
  return (
    <>
      <div className="rounded-xl border border-line bg-surface-subtle p-4 text-xs leading-relaxed text-ink-secondary">
        <strong className="font-semibold text-ink">Plain-language summary:</strong> You own the
        notes you upload. StudySage is a study aid—not a guarantee of grades or a substitute for
        checking your primary course materials. Please follow your school&rsquo;s academic
        integrity rules and back up important notes.
      </div>

      <section id="tos-acceptance" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">1. Acceptance of Terms</h2>
        <p>
          By accessing or using StudySage, you agree to be bound by these Terms of Service and our
          Privacy Policy. If you do not agree, do not use the Service. You must be at least 13 years
          old (or have permission from a parent, guardian, or educational institution) to use
          StudySage.
        </p>
      </section>

      <section id="tos-service" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          2. Service &amp; AI Limitations
        </h2>
        <p>
          StudySage helps students organize study materials, search uploaded notes with passage
          citations, generate flashcards, quizzes, and mind maps, transcribe scanned PDFs, and
          practice with optional voice chat. While we strive to ground answers in your notes,
          AI-generated answers, general-knowledge additions, OCR transcriptions, mind maps, and
          quizzes may occasionally be incomplete, outdated, or inaccurate. Always verify critical
          facts, formulas, and exam material against your original textbooks or instructor guidance.
          StudySage does not provide medical, legal, financial, or official academic advice.
        </p>
      </section>

      <section id="tos-accounts" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          3. Accounts, Google Drive &amp; Contacts
        </h2>
        <p>
          You may sign in with a Google account and optionally authorize Google Drive access to
          import files and back up your workspace, as well as read-only Google Contacts access to
          pick classmates and contact groups for your study groups. You are responsible for
          maintaining the security of your account, for any activity carried out under your
          session, and for obtaining permission before sharing exported group packs with others.
        </p>
      </section>

      <section id="tos-content" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          4. Your Content &amp; Ownership
        </h2>
        <p>
          You retain all ownership rights to the notes, documents, flashcards, and mind maps you
          create or upload. You grant StudySage a limited, temporary permission to process your
          content solely to deliver the features you request (such as indexing, citation lookup,
          OCR, summarization, or mind map generation). You represent that you have the legal right
          or educational permission to upload and process any materials you submit—including
          textbooks, lecture slides, or copyrighted works.
        </p>
      </section>

      <section id="tos-conduct" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          5. Academic Integrity &amp; Acceptable Use
        </h2>
        <p>You agree not to use StudySage to:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Violate your school, university, or testing organization&rsquo;s academic integrity
            policies (for example, during closed-book exams or graded assessments where AI tools
            are prohibited).
          </li>
          <li>
            Upload malware, illegal content, or confidential personal data of others without
            authorization.
          </li>
          <li>
            Bypass rate limits, scrape the Service, reverse-engineer server credentials, or submit
            automated abusive traffic that degrades availability for other students.
          </li>
          <li>
            Import content from private, restricted, or unauthorized internal network URLs.
          </li>
        </ul>
      </section>

      <section id="tos-backups" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          6. Local Storage &amp; Backups
        </h2>
        <p>
          Most StudySage workspace data is stored locally inside your browser and is subject to
          browser storage quotas (typically around 5 MB). Clearing browser data, switching devices,
          or exceeding storage limits can cause data loss. You are responsible for periodically
          exporting backups of important notes, flashcards, and Q&amp;A history.
        </p>
      </section>

      <section id="tos-limits" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          7. Quotas &amp; Third-Party Services
        </h2>
        <p>
          URL imports and local Ollama proxy requests are protected by per-minute rate limiting to
          prevent misuse. StudySage relies on your browser&rsquo;s capabilities (including Web
          Speech and Tesseract.js OCR) and optional third-party services you sign into directly
          (such as your own Google Drive, Gemini, or ChatGPT account), which operate under their
          own terms.
        </p>
      </section>

      <section id="tos-liability" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">
          8. Disclaimers &amp; Limitation of Liability
        </h2>
        <p>
          StudySage is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis
          without warranties of any kind, express or implied, including fitness for a particular
          purpose, accuracy, or uninterrupted availability. To the fullest extent permitted by law,
          StudySage and its contributors shall not be liable for any indirect, incidental, special,
          or consequential damages, including lost study data, browser storage overflows, exam
          outcomes, or third-party service interruptions arising from your use of the Service.
        </p>
      </section>

      <section id="tos-changes" className="scroll-mt-6 space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-ink">9. Changes &amp; Contact</h2>
        <p>
          We may modify these Terms or discontinue features from time to time. Continued use of
          StudySage after updated Terms are posted constitutes acceptance of the revised Terms. For
          questions regarding these Terms, contact{' '}
          <a
            href="mailto:legal@studysage.app"
            className="font-medium text-accent underline underline-offset-2"
          >
            legal@studysage.app
          </a>
          .
        </p>
      </section>
    </>
  );
}
