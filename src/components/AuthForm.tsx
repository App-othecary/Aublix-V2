import { Eye, EyeOff, Loader2 } from 'lucide-react';
import React, { useEffect, useId, useState } from 'react';
import { AuthMode, useAuth } from '../context/AuthContext';

interface AuthFormProps {
  headingId?: string;
  initialMode?: AuthMode;
  reason?: string | null;
  onSuccess?: () => void;
}

export function AuthForm({
  headingId,
  initialMode = 'signin',
  reason,
  onSuccess,
}: AuthFormProps) {
  const { signIn, signUp, supabaseConfigIssue } = useAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const formPanelId = useId();
  const errorId = useId();

  useEffect(() => {
    setMode(initialMode);
    setErrorMsg(null);
    setNoticeMsg(null);
  }, [initialMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    setLoading(true);
    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          onSuccess?.();
        }
      } else {
        const res = await signUp(email, password, displayName);
        if (res.error) {
          setErrorMsg(res.error);
        } else if (res.notice) {
          setNoticeMsg(res.notice);
        } else {
          onSuccess?.();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setNoticeMsg(null);
  };

  return (
    <div>
      <div>
        <h2
          id={headingId}
          className="font-display pr-10 text-2xl font-semibold tracking-tight text-[#F4F1EA]"
        >
          {mode === 'signin' ? 'Sign In to Aublix' : 'Create Your Account'}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-[#9BA1AE]">
          {reason ||
            (mode === 'signin'
              ? 'Sign in to access your profile, saved audiobooks, and listening progress.'
              : 'Create an account first—then personalize your bio, photo, and email privacy.')}
        </p>
      </div>

      {/* Mode Switch Tabs */}
      <div
        role="tablist"
        aria-label="Account authentication mode"
        className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-[#0B0D11] p-1 ring-1 ring-white/[0.07]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          aria-controls={formPanelId}
          onClick={() => switchMode('signin')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') switchMode('signup');
          }}
          className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
            mode === 'signin'
              ? 'bg-[#1B1F29] text-[#F4F1EA]'
              : 'text-[#9BA1AE] hover:text-[#F4F1EA]'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          aria-controls={formPanelId}
          onClick={() => switchMode('signup')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') switchMode('signin');
          }}
          className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
            mode === 'signup'
              ? 'bg-[#1B1F29] text-[#F4F1EA]'
              : 'text-[#9BA1AE] hover:text-[#F4F1EA]'
          }`}
        >
          Create Account
        </button>
      </div>

      <form
        id={formPanelId}
        onSubmit={handleSubmit}
        className="mt-5 space-y-4"
        noValidate={false}
      >
        {mode === 'signup' && (
          <div>
            <label
              htmlFor="auth-display-name"
              className="block text-xs font-medium text-[#C2C7D0]"
            >
              Display Name
            </label>
            <input
              id="auth-display-name"
              type="text"
              maxLength={60}
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="How other readers see you"
              className="mt-1.5 h-11 w-full rounded-xl bg-[#0B0D11] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="block text-xs font-medium text-[#C2C7D0]"
          >
            Email Address
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={errorMsg ? errorId : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1.5 h-11 w-full rounded-xl bg-[#0B0D11] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="block text-xs font-medium text-[#C2C7D0]"
          >
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              aria-invalid={Boolean(errorMsg)}
              aria-describedby={errorMsg ? errorId : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'signup' ? 'At least 6 characters' : 'Enter your password'
              }
              className="h-11 w-full rounded-xl bg-[#0B0D11] pr-12 pl-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#9BA1AE] hover:text-[#F4F1EA] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {supabaseConfigIssue && (
          <p
            role="status"
            className="rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs leading-relaxed text-[#C2C7D0] ring-1 ring-white/10"
          >
            {supabaseConfigIssue}
          </p>
        )}

        {errorMsg && (
          <p
            id={errorId}
            role="alert"
            className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 ring-1 ring-red-500/25"
          >
            {errorMsg}
          </p>
        )}

        {noticeMsg && (
          <p
            role="status"
            className="rounded-xl bg-[#E5A93C]/10 px-3.5 py-2.5 text-xs text-[#E5A93C] ring-1 ring-[#E5A93C]/30"
          >
            {noticeMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#E5A93C] text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#EEB854] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span className="sr-only">Submitting</span>
            </>
          ) : (
            <span>{mode === 'signin' ? 'Sign In' : 'Create Account & Continue'}</span>
          )}
        </button>
      </form>
    </div>
  );
}
