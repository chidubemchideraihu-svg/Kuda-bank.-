import { Component, type ErrorInfo, type ReactNode } from 'react';
import { parseFriendlyError } from '../lib/firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary:', error, info.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09070B] text-white flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-[#16111B] border border-[#2C2436] rounded-2xl p-6 space-y-4">
            <h1 className="text-lg font-semibold text-white">Something went wrong</h1>
            <p className="text-sm text-[#B7B2C2] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2.5 bg-[#5E239D] text-white text-sm font-medium rounded-lg hover:bg-[#6E2CB8] whitespace-nowrap"
            >
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
