import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onResetSamples?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    // Keep lightweight diagnostics in console without sending data anywhere
    console.error('[StudySage] Caught UI error:', error);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isHookOrChunkError =
      /useState|Invalid hook call|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
        this.state.message,
      );

    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <div className="rounded-xl border border-line bg-surface p-8">
          <AlertTriangle className="mx-auto h-7 w-7 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold text-ink">
            Something went wrong displaying this view
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            {isHookOrChunkError
              ? 'The app updated in the background. Reload the page to sync the latest modules.'
              : this.state.message}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={isHookOrChunkError ? this.handleReload : this.handleRetry}
              className="inline-flex items-center gap-2 rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{isHookOrChunkError ? 'Reload page' : 'Try again'}</span>
            </button>
            {!isHookOrChunkError && (
              <button
                type="button"
                onClick={this.handleReload}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
              >
                Reload page
              </button>
            )}
            {this.props.onResetSamples && (
              <button
                type="button"
                onClick={() => {
                  this.props.onResetSamples?.();
                  this.handleRetry();
                }}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
              >
                Reset sample notes
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
