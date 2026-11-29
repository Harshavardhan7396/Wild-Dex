import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { WildDexLogo } from '../common/WildDexLogo';
import {
  USERNAME_REGEX,
  checkUsernameAvailable,
  saveRequiredUsername,
} from '../../services/publicProfileService';

type AvailabilityState = 'idle' | 'invalid' | 'checking' | 'available' | 'taken' | 'error';

export const ChooseUsernameScreen: React.FC = () => {
  const { currentUser, userProfile, refreshUserProfile, applyLocalProfileUpdate, logout } =
    useAuth();

  const [username, setUsername] = useState('');
  const [availability, setAvailability] = useState<AvailabilityState>('idle');
  const [availabilityMessage, setAvailabilityMessage] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const checkSeqRef = useRef(0);

  const cleanUsername = username.trim();
  const isValidFormat = USERNAME_REGEX.test(cleanUsername);

  useEffect(() => {
    setSubmitError(null);

    if (!cleanUsername) {
      checkSeqRef.current += 1;
      setAvailability('idle');
      setAvailabilityMessage('3 to 20 characters using letters, numbers, or underscores.');
      return;
    }

    if (!USERNAME_REGEX.test(cleanUsername)) {
      checkSeqRef.current += 1;
      setAvailability('invalid');
      if (cleanUsername.length < 3) {
        setAvailabilityMessage('Username must be at least 3 characters.');
      } else if (cleanUsername.length > 20) {
        setAvailabilityMessage('Username must be 20 characters or fewer.');
      } else {
        setAvailabilityMessage('Use only letters, numbers, and underscores (_).');
      }
      return;
    }

    const seq = ++checkSeqRef.current;
    setAvailability('checking');
    setAvailabilityMessage('Checking availability...');

    const timer = setTimeout(async () => {
      try {
        const result = await checkUsernameAvailable(cleanUsername, currentUser?.id);
        if (checkSeqRef.current !== seq) return;

        if (result === 'available') {
          setAvailability('available');
          setAvailabilityMessage('Username is available.');
        } else {
          setAvailability('taken');
          setAvailabilityMessage('That username is already taken.');
        }
      } catch (err: any) {
        if (checkSeqRef.current !== seq) return;
        setAvailability('error');
        setAvailabilityMessage(err?.message || 'Could not check availability.');
      }
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [cleanUsername, currentUser?.id, retryCounter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isValidFormat || availability !== 'available' || saving) return;

    setSaving(true);
    setSubmitError(null);

    try {
      const savedUsername = await saveRequiredUsername({
        userId: currentUser.id,
        username: cleanUsername,
        fallbackDisplayName: userProfile?.displayName,
        fallbackBio: userProfile?.bio,
        fallbackAvatarUrl: userProfile?.photoURL,
      });

      applyLocalProfileUpdate({ username: savedUsername });
      await refreshUserProfile();
    } catch (err: any) {
      const msg = err?.message || 'Could not save username. Please try again.';
      setSubmitError(msg);
      if (msg.toLowerCase().includes('taken')) {
        setAvailability('taken');
        setAvailabilityMessage('That username is already taken.');
      }
    } finally {
      setSaving(false);
    }
  };

  const canSubmit = Boolean(
    currentUser && isValidFormat && availability === 'available' && !saving
  );

  return (
    <div className="min-h-screen w-full bg-[#FAF7F0] font-sans antialiased text-[#1b2a22] flex items-center justify-center p-4 sm:p-6">
      <main className="w-full max-w-md bg-[#FDFBF7] rounded-[28px] shadow-xl border border-[#DFD5C2]/70 p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-4">
            <WildDexLogo size="md" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1b2a22]">
            Choose your username
          </h1>
          <p className="mt-1.5 text-sm text-[#57685e] leading-relaxed">
            Pick a unique handle for your WildDex profile before continuing.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="required-username-input"
              className="block text-xs font-semibold uppercase tracking-wider text-[#57685e] mb-1.5"
            >
              Username
            </label>
            <div
              className={`flex items-center rounded-2xl border bg-white px-3.5 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-primary/20 ${
                availability === 'invalid' || availability === 'taken'
                  ? 'border-red-400 focus-within:border-red-500'
                  : availability === 'available'
                  ? 'border-emerald-500 focus-within:border-emerald-600'
                  : 'border-[#DFD5C2] focus-within:border-primary'
              }`}
            >
              <span className="text-[#6c7d73] font-semibold mr-1 select-none">@</span>
              <input
                id="required-username-input"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="nature_explorer"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={20}
                disabled={saving}
                className="w-full bg-transparent text-base text-[#1b2a22] placeholder:text-[#98a69e] focus:outline-none"
              />
              <div className="ml-2 flex items-center shrink-0">
                {availability === 'checking' && (
                  <span className="material-symbols-outlined text-[18px] text-[#57685e] animate-spin">
                    progress_activity
                  </span>
                )}
                {availability === 'available' && (
                  <span className="material-symbols-outlined text-[18px] text-emerald-600">
                    check_circle
                  </span>
                )}
                {(availability === 'taken' || availability === 'invalid') && (
                  <span className="material-symbols-outlined text-[18px] text-red-500">
                    cancel
                  </span>
                )}
              </div>
            </div>

            <div className="mt-2 min-h-[20px] flex items-center justify-between gap-2">
              <p
                className={`text-xs ${
                  availability === 'available'
                    ? 'text-emerald-700 font-medium'
                    : availability === 'taken' || availability === 'invalid'
                    ? 'text-red-600 font-medium'
                    : availability === 'error'
                    ? 'text-amber-700 font-medium'
                    : 'text-[#57685e]'
                }`}
              >
                {availabilityMessage ||
                  '3 to 20 characters using letters, numbers, or underscores.'}
              </p>

              {availability === 'error' && (
                <button
                  type="button"
                  onClick={() => setRetryCounter((c) => c + 1)}
                  className="text-xs font-semibold text-primary hover:underline shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          </div>

          {submitError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 font-medium">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full rounded-full bg-primary text-on-primary font-semibold text-sm py-3 px-5 shadow-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {saving && (
              <span className="material-symbols-outlined text-[18px] animate-spin">
                progress_activity
              </span>
            )}
            <span>{saving ? 'Saving...' : 'Save username'}</span>
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#DFD5C2]/60 flex items-center justify-between text-xs text-[#57685e]">
          <span className="truncate max-w-[210px]">{currentUser?.email || 'Signed in'}</span>
          <button
            type="button"
            onClick={() => logout()}
            disabled={saving}
            className="font-semibold text-[#1b2a22] hover:text-primary transition-colors shrink-0"
          >
            Sign out
          </button>
        </div>
      </main>
    </div>
  );
};
