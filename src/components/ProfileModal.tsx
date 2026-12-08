import { Camera, Eye, EyeOff, Loader2, Lock, Trash2, User, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { processAvatarFile } from '../lib/imageUpload';
import { useAccessibleDialog } from '../lib/useAccessibleDialog';

export function ProfileModal() {
  const {
    user,
    profileModalOpen,
    profilePromptReason,
    closeProfileModal,
    saveProfile,
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [email, setEmail] = useState('');
  const [emailVisible, setEmailVisible] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [maturePassword, setMaturePassword] = useState('');
  const [clearMaturePassword, setClearMaturePassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const headingId = useId();
  const bioCounterId = useId();
  const emailVisibilityHintId = useId();
  const matureHelpId = useId();
  const errorId = useId();

  const dialogRef = useAccessibleDialog(
    Boolean(profileModalOpen && user),
    closeProfileModal,
    closeButtonRef
  );

  useEffect(() => {
    if (!profileModalOpen) return;
    setDisplayName(user?.displayName || '');
    setBio(user?.bio || '');
    setEmail(user?.email || '');
    setEmailVisible(Boolean(user?.emailVisible));
    setAvatarUrl(user?.avatarUrl || '');
    setMaturePassword('');
    setClearMaturePassword(false);
    setErrorMsg(null);
  }, [profileModalOpen, user]);

  if (!profileModalOpen || !user) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setUploadingAvatar(true);
    try {
      const processed = await processAvatarFile(file);
      setAvatarUrl(processed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await saveProfile({
        displayName,
        bio,
        email,
        emailVisible,
        avatarUrl,
        maturePassword: maturePassword.trim() || undefined,
        clearMaturePassword,
      });
      if (res.error) setErrorMsg(res.error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={closeProfileModal}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          aria-hidden="true"
        />

        <motion.div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          initial={{ y: 32, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 32, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[#13161D] p-6 ring-1 ring-white/10 focus:outline-none sm:rounded-3xl sm:p-7"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2
                id={headingId}
                className="font-display text-2xl font-semibold text-[#F4F1EA]"
              >
                {user.profileCompleted ? 'Edit Profile' : 'Complete Your Profile'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#9BA1AE]">
                {profilePromptReason ||
                  'Add your photo, write a bio, choose email visibility, and optionally set a mature-book password.'}
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={closeProfileModal}
              aria-label="Close profile dialog"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#9BA1AE] transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            {/* Profile Picture Upload */}
            <div className="flex items-center gap-4">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-[#0B0D11] ring-2 ring-white/15">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt="Profile avatar preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#8C93A1]">
                    <User className="h-8 w-8" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  aria-label="Choose profile photo file"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/[0.08] px-3.5 text-xs font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-3.5 w-3.5 text-[#E5A93C]" aria-hidden="true" />
                  )}
                  <span>{avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
                </button>

                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    aria-label="Remove profile photo"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#9BA1AE] transition-colors hover:bg-white/[0.06] hover:text-red-300 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>

            {/* Display Name */}
            <div>
              <label
                htmlFor="profile-display-name"
                className="block text-xs font-medium text-[#C2C7D0]"
              >
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How other listeners see you"
                className="mt-1.5 h-11 w-full rounded-xl bg-[#0B0D11] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
              />
            </div>

            {/* Bio */}
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="profile-bio"
                  className="block text-xs font-medium text-[#C2C7D0]"
                >
                  Bio
                </label>
                <span
                  id={bioCounterId}
                  className="font-mono-tabular text-[11px] text-[#9BA1AE]"
                >
                  {bio.length}/240
                </span>
              </div>
              <textarea
                id="profile-bio"
                rows={3}
                maxLength={240}
                aria-describedby={bioCounterId}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Share your favorite genres, authors, or late-night listens..."
                className="mt-1.5 w-full resize-none rounded-xl bg-[#0B0D11] px-3.5 py-2.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
              />
            </div>

            {/* Email + Visibility Toggle */}
            <div className="space-y-3 rounded-2xl bg-[#0B0D11]/80 p-4 ring-1 ring-white/[0.07]">
              <div>
                <label
                  htmlFor="profile-email"
                  className="block text-xs font-medium text-[#C2C7D0]"
                >
                  Email Address (Optional)
                </label>
                <input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 h-11 w-full rounded-xl bg-[#13161D] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#F4F1EA]">
                    {emailVisible ? (
                      <Eye className="h-3.5 w-3.5 text-[#E5A93C]" aria-hidden="true" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-[#9BA1AE]" aria-hidden="true" />
                    )}
                    <span>
                      {emailVisible
                        ? 'Email visible to others'
                        : 'Email invisible to others'}
                    </span>
                  </p>
                  <p id={emailVisibilityHintId} className="mt-0.5 text-[11px] text-[#9BA1AE]">
                    {emailVisible
                      ? 'Your email appears on your public reader card.'
                      : 'Your email stays private and is omitted from public profiles.'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={emailVisible}
                  aria-label="Toggle email visibility"
                  aria-describedby={emailVisibilityHintId}
                  onClick={() => setEmailVisible((v) => !v)}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl px-1 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                >
                  <span
                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                      emailVisible ? 'bg-[#E5A93C]' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-[#0B0D11] transition-transform ${
                        emailVisible ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>

            {/* Optional Mature Content Password */}
            <div className="space-y-2.5 rounded-2xl bg-[#0B0D11]/80 p-4 ring-1 ring-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-mature-password"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#C2C7D0]"
                >
                  <Lock className="h-3.5 w-3.5 text-[#E5A93C]" aria-hidden="true" />
                  <span>Mature Content Password (Optional)</span>
                </label>

                {user?.hasMaturePassword && !clearMaturePassword && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearMaturePassword(true);
                      setMaturePassword('');
                    }}
                    className="min-h-[36px] rounded-md px-2 text-[11px] font-medium text-red-300 hover:underline focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                  >
                    Remove password
                  </button>
                )}
              </div>

              <input
                id="profile-mature-password"
                type="password"
                minLength={4}
                aria-describedby={matureHelpId}
                value={maturePassword}
                onChange={(e) => {
                  setMaturePassword(e.target.value);
                  setClearMaturePassword(false);
                }}
                placeholder={
                  user?.hasMaturePassword && !clearMaturePassword
                    ? 'Password set (leave blank to keep current)'
                    : 'Optional — only required for mature books'
                }
                className="h-11 w-full rounded-xl bg-[#13161D] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
              />
              <p id={matureHelpId} className="text-[11px] leading-relaxed text-[#9BA1AE]">
                Optional secondary lock for audiobooks of a more mature nature—separate
                from your account sign-in password.
              </p>
            </div>

            {errorMsg && (
              <p
                id={errorId}
                role="alert"
                className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 ring-1 ring-red-500/25"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-describedby={errorMsg ? errorId : undefined}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#E5A93C] text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#EEB854] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span className="sr-only">Saving profile</span>
                </>
              ) : (
                <span>{user ? 'Save Profile Changes' : 'Save Profile'}</span>
              )}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
