import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { BrandMark } from '@/components/BrandMark';

export function AuthPage() {
  const { login, toast } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(username, password);
      toast('Signed in to ADNEXA Studio OS', 'success');
    } catch (err: any) {
      setError(
        err.status === 404 || err.status === undefined
          ? "Can't reach the studio server. Check that it is running, then try again."
          : err.message || 'Invalid username or password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.15fr_1fr] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <section className="relative overflow-hidden bg-accent text-accent-ink min-h-[34vh] lg:min-h-dvh flex flex-col justify-end gap-10 p-6 sm:p-10 lg:p-14">
        <div aria-hidden="true" className="relative flex-1 hidden lg:block">
          <div className="ad-frame" style={{ left: 0, top: 0, width: '100%', maxHeight: '100%', aspectRatio: '16 / 9' }}>
            <span>16:9</span>
          </div>
          <div className="ad-frame" style={{ right: '7%', top: '9%', height: '91%', aspectRatio: '9 / 16' }}>
            <span>9:16</span>
          </div>
          <div className="ad-frame" style={{ left: '7%', top: '20%', height: '58%', aspectRatio: '1 / 1' }}>
            <span>1:1</span>
          </div>
        </div>
        <p className="display relative text-[clamp(2.25rem,5.6vw,5.25rem)] max-w-[11ch] !leading-[0.98]">
          Turning ideas into impactful ads.
        </p>
      </section>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[380px]">
          <div className="flex items-center gap-3 mb-10">
            <BrandMark className="w-10 h-10" />
            <div className="leading-tight">
              <div className="display text-lg">ADNEXA®</div>
              <div className="text-sm text-[var(--text-muted)]">Studio OS</div>
            </div>
          </div>

          <h1 className="display text-3xl">Sign in</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2 mb-7">Use your studio account.</p>

          {error && (
            <div role="alert" className="mb-5 px-3.5 py-3 rounded-lg border border-negative/40 bg-negative/10 text-sm text-negative">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="login-username" className="block text-sm font-medium mb-1.5">
                Username
              </label>
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input-field !py-3 !text-base"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field !py-3 !pr-12 !text-base"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full !py-3 !text-base">
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
