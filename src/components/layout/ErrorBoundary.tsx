import * as React from 'react';
import { AlertTriangle, RotateCcw, ShieldAlert } from 'lucide-react';
import { logger } from '../../utils/logger';
import { isDynamicImportError } from '../../utils/lazyWithRetry';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logger.error('ErrorBoundary caught UI error:', error?.name || 'RenderError');
    this.setState({ error, errorInfo });
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        void fetch('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            name: String(error?.name || 'RenderError').slice(0, 80),
            section: String(this.props.fallbackTitle || 'workspace').slice(0, 80),
            message: String(error?.message || '').slice(0, 240),
          }),
        }).catch(() => {
          // Ignore telemetry network errors silently
        });
      } catch {
        // Ignore telemetry serialization errors
      }
    }
  }

  private handleReset = () => {
    if (this.state.error && isDynamicImportError(this.state.error) && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 bg-rose-50/80 border border-rose-200 rounded-xl shadow-xs space-y-4 my-4 animate-fadeIn">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 bg-rose-600 text-white rounded-xl shadow-xs shrink-0 mt-0.5">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="space-y-1 min-w-0 flex-1">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                {this.props.fallbackTitle || 'Terjadi Kendala Tampilan'}
              </h3>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Terjadi kesalahan saat menampilkan bagian ini. Halaman utama aplikasi tetap berjalan normal, silakan muat ulang bagian ini.
              </p>
            </div>
          </div>

          {this.state.error && (
            <div className="p-3 bg-slate-900 text-slate-200 rounded-xl font-mono text-xs overflow-x-auto border border-slate-800 space-y-1">
              <div className="text-rose-400 font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Detail kendala: {this.state.error.message}</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-rose-100">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white font-semibold text-xs rounded-lg transition cursor-pointer flex items-center gap-1.5 min-h-[40px]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Muat Ulang Bagian Ini</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
