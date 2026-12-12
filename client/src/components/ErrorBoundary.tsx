import { Component, type ErrorInfo, type ReactNode } from 'react';
import { t } from '../i18n';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-md rounded-lg border border-line bg-surface px-6 py-6">
          <p className="text-sm font-medium">{t('Something broke on this page')}</p>
          <p className="mt-1 text-[13px] break-words text-muted">{this.state.error.message}</p>
          <p className="mt-3 text-[13px] text-muted">{t('Your snipes are safe, they live on the server and keep being watched.')}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 h-8 rounded-md bg-accent px-3 text-[13px] font-medium text-white hover:bg-navy"
          >
            {t('Reload')}
          </button>
        </div>
      </div>
    );
  }
}
