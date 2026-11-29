import React from 'react';
import { Link } from 'react-router-dom';

interface RouteErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  isChunkLoadError: boolean;
}

export class RouteErrorBoundary extends React.Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunkLoadError: false };
  }

  static getDerivedStateFromError(error: unknown): RouteErrorBoundaryState {
    const message =
      error instanceof Error ? error.message : String(error || '');
    const isChunkLoadError =
      /failed to fetch dynamically imported module|loading chunk|importing a module script failed|invalid hook call|reading 'usecontext'|reading "usecontext"|reading 'usestate'|reading 'useeffect'/i.test(
        message
      );
    return {
      hasError: true,
      isChunkLoadError,
    };
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkLoadError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, isChunkLoadError: false });
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-3xl bg-surface-container-low border border-outline-variant/30 p-6 shadow-sm text-center flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-error-container text-on-error-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                {this.state.isChunkLoadError ? 'wifi_off' : 'error'}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <h2 className="font-headline-sm text-lg font-bold text-on-surface">
                {this.state.isChunkLoadError
                  ? 'Page could not be loaded'
                  : 'Something went wrong'}
              </h2>
              <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
                {this.state.isChunkLoadError
                  ? 'This part of the app could not be reached right now. Please try again or reload the page.'
                  : 'An unexpected error interrupted this page. You can try again or go back home.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 w-full">
              <button
                type="button"
                onClick={this.state.isChunkLoadError ? this.handleReload : this.handleRetry}
                className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold hover:opacity-95 active:scale-[0.98] transition-all inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  refresh
                </span>
                <span>{this.state.isChunkLoadError ? 'Reload page' : 'Try again'}</span>
              </button>

              {this.state.isChunkLoadError && (
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="min-h-[44px] px-4 py-2.5 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors"
                >
                  Retry view
                </button>
              )}

              <Link
                to="/"
                onClick={this.handleRetry}
                className="min-h-[44px] px-4 py-2.5 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors inline-flex items-center"
              >
                Home
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
