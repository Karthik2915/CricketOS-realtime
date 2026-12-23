import { Component, ReactNode } from 'react';

/** Keeps one broken page from blanking the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto mt-20 max-w-md rounded-2xl border border-red-900 bg-slate-900 p-6 text-center">
        <p className="text-lg font-bold">Something went wrong</p>
        <p className="mt-1 text-sm text-slate-400">The page hit an unexpected error. Your scoring data is safe on this device and on the server.</p>
        <button className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 font-semibold" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}
