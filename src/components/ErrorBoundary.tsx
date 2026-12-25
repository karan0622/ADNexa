import React from 'react';

/** Keeps one broken screen from blanking the whole app. Give it a key to reset on navigation. */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Screen crashed:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="surface-card max-w-lg p-8">
        <h1 className="text-2xl">This screen couldn't load</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-2">
          Your saved records are not affected. Reload to try again, or open another page from the menu.
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-5">
          Reload
        </button>
      </div>
    );
  }
}
