import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { ChevronDown, ChevronLeft, Eye, EyeOff, Gift, Headphones, Mail, RefreshCw } from 'lucide-react';
import { auth, googleProvider, parseFriendlyError } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

type AuthStep = 'welcome' | 'choose-account' | 'register' | 'signin' | 'reset';

interface RegistrationMeta {
  displayName: string;
  phone: string;
  accountType: string;
  referralCode: string;
}

interface AuthScreenProps {
  pendingVerificationUser: User | null;
  onVerificationRefresh: () => Promise<void>;
  onRegistrationMeta?: (meta: RegistrationMeta) => void;
}

export function AuthScreen({
  pendingVerificationUser,
  onVerificationRefresh,
  onRegistrationMeta,
}: AuthScreenProps) {
  const [step, setStep] = useState<AuthStep>('welcome');
  const [selectedAccountType, setSelectedAccountType] = useState<'Naira Account' | 'Multicurrency Account'>(
    'Naira Account',
  );

  // Original Create Account form fields
  const [accountName, setAccountName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regShowPass, setRegShowPass] = useState(false);
  const [regShowConfirmPass, setRegShowConfirmPass] = useState(false);
  const [regReferralOpen, setRegReferralOpen] = useState(false);
  const [referralCode, setReferralCode] = useState('');

  // Sign In & Reset fields
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [showSupportInfo, setShowSupportInfo] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const clearAlerts = () => {
    setError('');
    setNotice('');
  };

  const handleGoogleSignIn = async () => {
    clearAlerts();
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const canSubmitRegister =
    accountName.trim().length >= 2 &&
    /^\d{10,11}$/.test(phoneNumber.trim()) &&
    regEmail.includes('@') &&
    regPassword.length >= 6 &&
    regPassword === regConfirmPassword;

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();

    if (accountName.trim().length < 2) {
      setError('Please enter your Account Name');
      return;
    }
    if (!/^\d{10,11}$/.test(phoneNumber.trim())) {
      setError('Phone Number must be 10 or 11 digits');
      return;
    }
    if (!regEmail.trim().includes('@')) {
      setError('Please enter a valid Email Address');
      return;
    }
    if (regPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setBusy(true);
    try {
      const meta: RegistrationMeta = {
        displayName: accountName.trim(),
        phone: phoneNumber.trim(),
        accountType: selectedAccountType,
        referralCode: referralCode.trim(),
      };
      onRegistrationMeta?.(meta);

      const cred = await createUserWithEmailAndPassword(auth, regEmail.trim(), regPassword);
      await updateProfile(cred.user, { displayName: meta.displayName.slice(0, 100) });
      await sendEmailVerification(cred.user);
      setNotice('Verification email sent. Check your inbox to activate your account.');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!signInEmail.trim().includes('@')) {
      setError('Please enter a valid Email Address');
      return;
    }
    if (signInPassword.length < 6) {
      setError('Enter your password (minimum 6 characters)');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, signInEmail.trim(), signInPassword);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!resetEmail.trim().includes('@')) {
      setError('Please enter a valid Email Address');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, resetEmail.trim());
      setNotice('Password reset link sent to your email address.');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationUser) return;
    clearAlerts();
    setBusy(true);
    try {
      await sendEmailVerification(pendingVerificationUser);
      setNotice(`Verification link resent to ${pendingVerificationUser.email}.`);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    clearAlerts();
    setBusy(true);
    try {
      await onVerificationRefresh();
      if (auth.currentUser && !auth.currentUser.emailVerified) {
        setError('Your email address is not yet verified. Open the link in your inbox, then tap continue.');
      }
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  // Shared centered phone-width canvas on desktop, full width on mobile
  const shell = (content: React.ReactNode) => (
    <div className="min-h-screen bg-[#09070B] text-white flex justify-center">
      <div className="w-full max-w-[430px] min-h-screen flex flex-col bg-[#09070B]">{content}</div>
    </div>
  );

  // Email verification gate after registering with Email & Password
  if (pendingVerificationUser) {
    return shell(
      <div className="min-h-screen flex flex-col justify-between px-5 pt-8 pb-8">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <span className="font-black text-[26px] tracking-tighter text-white uppercase">KUDA</span>
            <Mail className="w-6 h-6 text-[#A864F5]" />
          </div>
          <div className="space-y-2 pt-4">
            <h1 className="text-[20px] font-extrabold text-white">Verify Your Email Address</h1>
            <p className="text-[13px] text-[#C8C5D0] leading-relaxed">
              We sent a verification link to{' '}
              <span className="text-white font-semibold">{pendingVerificationUser.email}</span>. Open it to
              activate your cloud-synced account.
            </p>
          </div>
          {error && (
            <div className="p-3 rounded-xl bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-[#11261E] border border-[#166534] text-xs text-[#86EFAC]">
              {notice}
            </div>
          )}
        </div>

        <div className="space-y-3 pt-6">
          <button
            type="button"
            disabled={busy}
            onClick={handleCheckVerified}
            className="w-full py-4 rounded-xl bg-[#5E239D] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{busy ? 'Checking...' : "I've Verified — Continue"}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResendVerification}
            className="w-full py-4 rounded-xl bg-[#241D29] text-white font-bold text-sm disabled:opacity-50"
          >
            Resend Verification Email
          </button>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full py-2.5 text-xs font-semibold text-[#C8C5D0] hover:text-white"
          >
            Sign out and use another account
          </button>
        </div>
      </div>,
    );
  }

  // WELCOME SCREEN (exact match to original)
  if (step === 'welcome') {
    return shell(
      <div className="min-h-screen flex flex-col justify-between px-5 pt-6 pb-8">
        <div>
          <div className="grid grid-cols-6 gap-1.5 mb-7">
            <div className="h-1 rounded-full bg-[#A864F5]" />
            <div className="h-1 rounded-full bg-[#2A2233]" />
            <div className="h-1 rounded-full bg-[#2A2233]" />
            <div className="h-1 rounded-full bg-[#2A2233]" />
            <div className="h-1 rounded-full bg-[#2A2233]" />
            <div className="h-1 rounded-full bg-[#2A2233]" />
          </div>
          <div className="text-center">
            <span className="font-black text-[28px] tracking-tighter text-white uppercase select-none">
              KUDA
            </span>
          </div>
        </div>

        <div className="my-auto flex flex-col items-center py-6">
          <div className="w-64 h-60 flex items-center justify-center mb-4">
            <svg viewBox="0 0 280 250" className="w-full h-full" aria-hidden="true">
              <path d="M52 135 C22 125, 16 95, 42 78 C55 96, 60 115, 52 135 Z" fill="#18B84B" />
              <path d="M46 112 C20 100, 18 68, 48 56 C58 76, 56 96, 46 112 Z" fill="#21D058" />
              <path d="M225 128 C255 118, 262 88, 236 72 C222 90, 218 110, 225 128 Z" fill="#18B84B" />
              <path d="M232 104 C258 92, 260 62, 230 50 C220 70, 222 88, 232 104 Z" fill="#21D058" />
              <ellipse cx="142" cy="46" rx="14" ry="17" fill="#E6B48F" />
              <path
                d="M129 48 C130 58, 136 63, 142 63 C148 63, 154 58, 155 48 C151 52, 133 52, 129 48 Z"
                fill="#2A1E17"
              />
              <path d="M108 82 C112 67, 126 64, 142 64 C158 64, 172 67, 176 82 L172 132 L112 132 Z" fill="#F2F4F8" />
              <path d="M116 132 L168 132 L164 162 L120 162 Z" fill="#92B8E8" />
              <ellipse cx="94" cy="68" rx="13" ry="16" fill="#7D482A" />
              <path d="M81 64 C81 51, 102 49, 106 60 C98 58, 88 60, 81 64 Z" fill="#1E1612" />
              <path d="M62 106 C64 88, 78 84, 94 84 C110 84, 120 92, 122 110 L118 152 L66 152 Z" fill="#2155B8" />
              <rect x="111" y="96" width="11" height="15" rx="2" fill="#F5B041" />
              <ellipse cx="188" cy="72" rx="13" ry="16" fill="#9A5B36" />
              <path d="M188 55 C202 55, 212 68, 214 92 L203 94 C201 76, 196 66, 188 55 Z" fill="#1E1612" />
              <circle cx="195" cy="78" r="3" fill="#F4D03F" />
              <path d="M168 112 C170 92, 180 88, 192 88 C204 88, 212 96, 212 114 L208 148 L170 148 Z" fill="#FF8C00" />
              <path d="M144 152 L208 148 L216 218 L142 218 Z" fill="#F7C631" />
              <path
                d="M152 165 L168 175 M178 162 L195 174 M156 190 L175 202 M184 188 L202 200"
                stroke="#D97706"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <rect x="132" y="162" width="14" height="56" fill="#2155B8" />
              <ellipse cx="139" cy="218" rx="34" ry="7" fill="#2155B8" />
              <ellipse cx="136" cy="152" rx="68" ry="18" fill="#89C4E8" />
              <rect x="94" y="139" width="12" height="12" rx="2" fill="#138D46" />
              <rect x="172" y="124" width="12" height="12" rx="2" fill="#138D46" />
              <rect x="164" y="146" width="12" height="12" rx="2" fill="#138D46" />
            </svg>
          </div>
          <div className="text-center max-w-[310px]">
            <h1 className="text-[24px] font-extrabold uppercase tracking-tight text-white mb-2.5">
              WELCOME TO KUDA
            </h1>
            <p className="text-[13px] text-[#C8C5D0] leading-relaxed">
              Get monthly free transfers, a debit card, pay your bills and send money across borders.
            </p>
          </div>
        </div>

        <div className="space-y-3 pt-4">
          {error && (
            <div className="p-3 rounded-xl bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setStep('choose-account');
            }}
            className="w-full py-4 rounded-xl bg-[#241D29] hover:bg-[#2F2636] text-white font-bold text-sm"
          >
            Open a new account
          </button>
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setStep('signin');
            }}
            className="w-full py-4 rounded-xl bg-[#241D29] hover:bg-[#2F2636] text-white font-bold text-sm"
          >
            Already have an account? Sign in
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="w-full py-3.5 rounded-xl bg-white hover:bg-[#F3F4F6] text-[#111827] font-bold text-sm flex items-center justify-center gap-2.5 disabled:opacity-50"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
          <PWAInstallButton variant="full" showFallbackAlways />
        </div>
      </div>,
    );
  }

  // CHOOSE ACCOUNT SCREEN (exact match to original)
  if (step === 'choose-account') {
    return shell(
      <div className="min-h-screen flex flex-col px-5 pt-5 pb-8">
        <div className="flex items-center justify-between mb-8">
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setStep('welcome');
            }}
            aria-label="Back"
            className="w-9 h-9 rounded-xl bg-[#1E1824] flex items-center justify-center text-white"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-[15px] font-bold text-white">Choose Account</h1>
          <span className="w-9" />
        </div>
        <h2 className="text-[19px] font-extrabold text-white mb-1.5">What would you like to do with Kuda?</h2>
        <p className="text-[13px] text-[#C8C5D0] mb-6">Choose an option that suits your needs.</p>
        <div className="space-y-3.5">
          <button
            type="button"
            onClick={() => {
              setSelectedAccountType('Naira Account');
              clearAlerts();
              setStep('register');
            }}
            className="w-full bg-[#1E1824] hover:bg-[#26202E] rounded-2xl p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3.5">
              <div className="relative w-12 h-12 rounded-full bg-[#163A2A] flex items-center justify-center shrink-0">
                <div className="w-6 h-4 rounded-[2px] overflow-hidden grid grid-cols-3">
                  <div className="bg-[#008751]" />
                  <div className="bg-white" />
                  <div className="bg-[#008751]" />
                </div>
                <span className="w-4 h-4 rounded-full bg-[#5E239D] text-white text-[9px] font-extrabold flex items-center justify-center absolute -top-0.5 -right-0.5">
                  N
                </span>
              </div>
              <span className="text-[14px] font-bold text-white">Open a Naira Account</span>
            </div>
            <ChevronLeft className="w-4 h-4 text-white/80 rotate-180 shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedAccountType('Multicurrency Account');
              clearAlerts();
              setStep('register');
            }}
            className="w-full bg-[#1E1824] hover:bg-[#26202E] rounded-2xl p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-[#1D3542] flex items-center justify-center shrink-0 relative">
                <span className="w-4 h-4 rounded-full bg-[#2ECC71] text-[#120E16] text-[9px] font-black flex items-center justify-center -ml-2">
                  $
                </span>
                <span className="w-4 h-4 rounded-full bg-[#F1C40F] text-[#120E16] text-[9px] font-black flex items-center justify-center -mt-3 -ml-0.5">
                  £
                </span>
                <span className="w-4 h-4 rounded-full bg-[#3498DB] text-[#120E16] text-[9px] font-black flex items-center justify-center mt-3 -ml-3">
                  €
                </span>
              </div>
              <span className="text-[14px] font-bold text-white">Open Multicurrency Account</span>
            </div>
            <ChevronLeft className="w-4 h-4 text-white/80 rotate-180 shrink-0" />
          </button>
        </div>
      </div>,
    );
  }

  // REGISTER A NEW ACCOUNT SCREEN (EXACT match to original Create Account screen!)
  if (step === 'register') {
    return shell(
      <form onSubmit={handleRegisterSubmit} className="min-h-screen flex flex-col justify-between px-5 pt-5 pb-7">
        <div>
          <div className="mb-5">
            <button
              type="button"
              onClick={() => {
                clearAlerts();
                setStep('choose-account');
              }}
              aria-label="Back"
              className="w-9 h-9 rounded-xl bg-[#1E1824] flex items-center justify-center text-white"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          </div>
          <h1 className="text-[20px] font-extrabold text-white mb-1.5">Register a New Account</h1>
          <p className="text-[13px] text-[#C8C5D0] leading-relaxed mb-5">
            Create a Kuda profile with your account details, email address and a strong password.
          </p>

          <div className="space-y-3.5">
            <div>
              <label htmlFor="reg-account-name" className="block text-xs font-semibold text-white mb-1.5">
                Account Name
              </label>
              <input
                id="reg-account-name"
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Put Your Full Name Details"
                className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl px-4 py-3.5 border-b-2 border-[#A864F5] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="reg-phone" className="block text-xs font-semibold text-white">
                  Phone Number
                </label>
              </div>
              <input
                id="reg-phone"
                type="tel"
                maxLength={11}
                inputMode="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 11))}
                placeholder="Put Your Phone Number Details."
                className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm font-semibold tabular-nums rounded-xl px-4 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold text-white mb-1.5">
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="youremail@here.com"
                className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl px-4 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
              />
            </div>

            <div>
              <label htmlFor="reg-pass" className="block text-xs font-semibold text-white mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="reg-pass"
                  type={regShowPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl pl-4 pr-11 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
                />
                <button
                  type="button"
                  aria-label={regShowPass ? 'Hide password' : 'Show password'}
                  onClick={() => setRegShowPass((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/80 hover:text-white"
                >
                  {regShowPass ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-cpass" className="block text-xs font-semibold text-white mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="reg-cpass"
                  type={regShowConfirmPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl pl-4 pr-11 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
                />
                <button
                  type="button"
                  aria-label={regShowConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setRegShowConfirmPass((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/80 hover:text-white"
                >
                  {regShowConfirmPass ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <div className="bg-[#1E1824] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setRegReferralOpen((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-lg bg-[#2B2335] flex items-center justify-center text-white">
                    <Gift className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-bold text-white">Have a referral code?</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-white ${regReferralOpen ? 'rotate-180' : ''}`} />
              </button>
              {regReferralOpen && (
                <div className="px-4 pb-3.5">
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="Enter referral code (optional)"
                    className="w-full bg-[#15111A] text-white placeholder-[#7A7682] text-xs rounded-lg px-3 py-2.5 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}
            {notice && (
              <div className="p-3 rounded-xl bg-[#11261E] border border-[#166534] text-xs text-[#86EFAC]">
                {notice}
              </div>
            )}
          </div>
        </div>

        <div className="pt-6">
          <button
            type="submit"
            disabled={busy}
            className={`w-full py-4 rounded-xl font-bold text-sm mb-3 disabled:opacity-60 ${
              canSubmitRegister
                ? 'bg-[#5E239D] hover:bg-[#7C3AED] text-white'
                : 'bg-[#8668A8] text-white/85'
            }`}
          >
            {busy ? 'Creating Account...' : 'Register'}
          </button>
          <p className="text-[11px] text-[#C8C5D0] text-center leading-relaxed">
            By tapping &apos;Register&apos;, you agree to our{' '}
            <span className="underline font-bold text-white">Terms &amp; Conditions</span> and{' '}
            <span className="underline font-bold text-white">Privacy Policy.</span>
          </p>
        </div>
      </form>,
    );
  }

  // SIGN IN SCREEN (exact match to original "HI, THERE!" screen with real Firebase Auth)
  if (step === 'signin') {
    const ready = signInEmail.includes('@');
    return shell(
      <form onSubmit={handleSignInSubmit} className="min-h-screen flex flex-col justify-between px-5 pt-5 pb-8">
        <div>
          <div className="flex items-center justify-between mb-8">
            <button
              type="button"
              onClick={() => {
                clearAlerts();
                setStep('welcome');
              }}
              aria-label="Back"
              className="w-9 h-9 rounded-xl bg-[#1E1824] flex items-center justify-center text-white"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowSupportInfo((v) => !v)}
              aria-label="Help"
              className="w-9 h-9 rounded-xl bg-[#1E1824] flex items-center justify-center text-white"
            >
              <Headphones className="w-5 h-5" />
            </button>
          </div>

          {showSupportInfo && (
            <div className="mb-5 p-3 rounded-xl bg-[#1E1824] text-xs text-[#C8C5D0] leading-relaxed">
              Sign in with the same Google account or Email &amp; Password on any phone or browser to access
              your synchronized balance and transactions.
            </div>
          )}

          <div className="flex flex-col items-center text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-[#5E239D] flex flex-col items-center justify-center leading-none font-black text-xs tracking-tighter text-[#E2C2FF] mb-4">
              <span>KU</span>
              <span>DA</span>
            </div>
            <h1 className="text-[26px] font-extrabold uppercase tracking-tight text-white">HI, THERE!</h1>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="signin-email" className="block text-xs font-semibold text-white mb-1.5">
                Email Address
              </label>
              <input
                id="signin-email"
                type="email"
                autoComplete="email"
                value={signInEmail}
                onChange={(e) => setSignInEmail(e.target.value)}
                placeholder="youremail@here.com"
                className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl px-4 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="signin-password" className="block text-xs font-semibold text-white">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    clearAlerts();
                    setResetEmail(signInEmail);
                    setStep('reset');
                  }}
                  className="text-xs text-[#A864F5] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="signin-password"
                type="password"
                autoComplete="current-password"
                value={signInPassword}
                onChange={(e) => setSignInPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl px-4 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3 pt-6">
          <button
            type="submit"
            disabled={busy}
            className={`w-full py-4 rounded-xl font-bold text-sm disabled:opacity-60 ${
              ready ? 'bg-[#5E239D] hover:bg-[#7C3AED] text-white' : 'bg-[#8668A8] text-white/85'
            }`}
          >
            {busy ? 'Signing in...' : 'Sign in'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="w-full py-3.5 rounded-xl bg-white hover:bg-[#F3F4F6] text-[#111827] font-bold text-sm disabled:opacity-50"
          >
            Continue with Google
          </button>
        </div>
      </form>,
    );
  }

  // PASSWORD RESET SCREEN
  return shell(
    <form onSubmit={handleResetSubmit} className="min-h-screen flex flex-col justify-between px-5 pt-5 pb-8">
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => {
            clearAlerts();
            setStep('signin');
          }}
          aria-label="Back"
          className="w-9 h-9 rounded-xl bg-[#1E1824] flex items-center justify-center text-white"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-[20px] font-extrabold text-white mb-1.5">Reset Password</h1>
          <p className="text-[13px] text-[#C8C5D0] leading-relaxed">
            Enter your account email and we will send you a password reset link.
          </p>
        </div>
        <div>
          <label htmlFor="reset-email" className="block text-xs font-semibold text-white mb-1.5">
            Email Address
          </label>
          <input
            id="reset-email"
            type="email"
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
            placeholder="youremail@here.com"
            className="w-full bg-[#1E1824] text-white placeholder-[#7A7682] text-sm rounded-xl px-4 py-3.5 focus:outline-none focus:ring-1 focus:ring-[#A864F5]"
          />
        </div>
        {error && (
          <div className="p-3 rounded-xl bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-[#11261E] border border-[#166534] text-xs text-[#86EFAC]">
            {notice}
          </div>
        )}
      </div>
      <button
        type="submit"
        disabled={busy}
        className="w-full py-4 rounded-xl bg-[#5E239D] hover:bg-[#7C3AED] text-white font-bold text-sm disabled:opacity-60"
      >
        {busy ? 'Sending...' : 'Send Reset Link'}
      </button>
    </form>,
  );
}
