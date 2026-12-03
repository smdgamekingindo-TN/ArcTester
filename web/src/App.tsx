import { useContext, useEffect, useRef, useState } from "react";
import { safeStorage } from "./safeStorage";
import { getBrowserDeviceFingerprint } from "./deviceFingerprint";
import StudentPracticeSession, { type PracticeSessionTest } from "./StudentPracticeSession";
import StudentAssignedExams from "./StudentAssignedExams";
import StudentPracticeResults, { type PracticeResult } from "./StudentPracticeResults";
import { buildPracticeConfig, type PracticeConfig, type PracticeQuestionType } from "./practiceConfig";
import { ApiRequestError, createApiClient } from "./apiClient";
import { getRemainingPracticeSeconds } from "./practiceTimer";
import AdminWorkspace from "./AdminWorkspace";
import AuthScreen, { type AcademicRegistration, type LegalAcceptance } from "./AuthScreen";
import StudentNavigation, { type StudentPage } from "./StudentNavigation";
import StudentAnnouncementDialog from "./StudentAnnouncementDialog";
import StudentNotificationsInbox from "./StudentNotificationsInbox";
import { useStudentCommunications, type StudentNotification } from "./useStudentCommunications";
import StudentProgress, { DashboardProgressSummary } from "./StudentProgress";
import StudentGamification from "./StudentGamification";
import StudentMastery from "./StudentMastery";
import StudentQuestionBankBrowser from "./StudentQuestionBankBrowser";
import StudentQuestionBankStats from "./StudentQuestionBankStats";
import StudentDashboardWelcome from "./StudentDashboardWelcome";
import StudentPracticeQuickActions from "./StudentPracticeQuickActions";
import StudentPracticeSubjectTopicFilters from "./StudentPracticeSubjectTopicFilters";
import StudentPracticePaperConfiguration from "./StudentPracticePaperConfiguration";
import StudentPracticeResumePreview from "./StudentPracticeResumePreview";
import StudentAnalytics from "./StudentAnalytics";
import StudentMcpAssistant from "./StudentMcpAssistant";
import StudentPracticeHistory from "./StudentPracticeHistory";
import StudentSavedPracticeExams from "./StudentSavedPracticeExams";
import StudentMaterials from "./StudentMaterials";
import StudentComingSoon from "./StudentComingSoon";
import StudentAccountSettings from "./StudentAccountSettings";
import StudentAbout from "./StudentAbout";
import AppSplash from "./components/AppSplash";
import Toast from "./components/Toast";
import { OnlineStatusContext } from "./OnlineStatusContext";

const API = (import.meta.env.PROD ? "/api" : import.meta.env.VITE_API_URL || "https://arctester.onrender.com").replace(/\/+$/, "");
const request = createApiClient(API);
function loadRegistrationCaptcha(){return request<{svg:string;token:string}>("/auth/captcha/challenge")}
type User = { id: number; email: string; role: "ADMIN" | "STUDENT"; fullName?: string | null; collegeName?: string | null; collegeCode?: string | null; postalPin?: string | null; branchName?: string | null; branchCode?: string | null; registrationNumber?: string | null };
type OAuthRequestData = {
  client_id: string;
  redirect_uri: string;
  response_type: "code";
  code_challenge: string;
  code_challenge_method: "S256";
  scope?: string;
  state?: string;
  resource?: string;
  clientName?: string;
};
function readOAuthRequestFromLocation(): OAuthRequestData | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get("connectArcTester") !== "1") return null;
  const encoded = params.get("oauthRequest");
  if (!encoded || encoded.length > 12000) return null;
  try {
    const decoded = new TextDecoder().decode(base64UrlToBytes(encoded));
    const value = JSON.parse(decoded) as Partial<OAuthRequestData>;
    if (
      typeof value.client_id !== "string" ||
      typeof value.redirect_uri !== "string" ||
      value.response_type !== "code" ||
      typeof value.code_challenge !== "string" ||
      value.code_challenge_method !== "S256"
    ) return null;
    return value as OAuthRequestData;
  } catch { return null; }
}
function safeChatGptRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "chatgpt.com" || url.hostname.endsWith(".chatgpt.com") || url.hostname === "chat.openai.com");
  } catch { return false; }
}

type Bank = { total: number; practiceTotal?: number; subjects: { subject: string; count: number; practiceCount?: number; topics?: { topic: string; count: number; practiceCount?: number }[] }[] };
type Test = PracticeSessionTest;
type RestoredTest = Omit<Test, "warnings"> & { warnings?: string[]; serverNow: string; saved: { questionId: number; selectedIndex: number | null; response?: unknown }[] };
function validPracticeAnswer(question: PracticeSessionTest["questions"][number], value: unknown): boolean {
 const type=question.questionType||"mcq";
 if(type==="mcq"||type==="true_false")return Number.isInteger(value)&&Number(value)>=0&&Number(value)<question.options.length;
 if(type==="multi_select")return Array.isArray(value)&&value.every(v=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<question.options.length);
 if(type==="fill_blank")return typeof value==="string";
 if(type==="numeric")return typeof value==="number"&&Number.isFinite(value);
 if(type==="matching"){const left=Array.isArray(question.promptData?.left)?question.promptData.left:[],right=Array.isArray(question.promptData?.right)?question.promptData.right:[];return Array.isArray(value)&&value.length===left.length&&value.every(v=>v===null||Number.isInteger(v)&&Number(v)>=0&&Number(v)<right.length);}
 return false;
}
function practiceAnswersKey(attemptId: number | string): string { return `arctester-practice-answers-${attemptId}`; }
type Result = PracticeResult;

function OnlineStatusBanner() {
  const isOnline = useContext(OnlineStatusContext);
  return (
    !isOnline && (
      <div className="error" style={{ padding: "8px 16px", marginBottom: "8px", textAlign: "center" }}>
        <strong>Offline</strong> &mdash; You are currently offline. Some learning updates require a connection.
      </div>
    )
  );
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}
function toWebAuthnBufferSource(value: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(value.byteLength);
  new Uint8Array(buffer).set(value);
  return buffer;
}
function bytesToBase64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value); let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [sessionRestoring, setSessionRestoring] = useState(true);
  const [bank, setBank] = useState<Bank | null>(null);
  const [email, setEmail] = useState(() => { const params = new URLSearchParams(window.location.search); return params.get("verifyEmail") === "1" ? (params.get("email") ?? "") : ""; });
  const [password, setPassword] = useState("");
  const [academicProfile, setAcademicProfile] = useState<AcademicRegistration>({ fullName: "", collegeName: "", collegeCode: "", registrationNumber: "", branchName: "", branchCode: "" });
  const [practiceSubjects, setPracticeSubjects] = useState<string[]>([]);
  const [practiceTopicKeys, setPracticeTopicKeys] = useState<string[]>([]);
  const [practiceQuestionCount, setPracticeQuestionCount] = useState(20);
  const [practiceDifficulty, setPracticeDifficulty] = useState<"any" | "easy" | "medium" | "hard">("any");
  const [practiceDurationMinutes, setPracticeDurationMinutes] = useState(20);
  const [practiceQuestionTypes, setPracticeQuestionTypes] = useState<PracticeQuestionType[]>([]);
  const [register, setRegister] = useState(false);
  const [emailVerificationPendingEmail, setEmailVerificationPendingEmail] = useState(() => { const params = new URLSearchParams(window.location.search); return params.get("verifyEmail") === "1" ? (params.get("email") ?? "") : ""; });
  const [googleCredential, setGoogleCredential] = useState("");
  const [googleProfileCompletion, setGoogleProfileCompletion] = useState(false);
  const [twoFactorChallenge, setTwoFactorChallenge] = useState("");
  const [passwordResetToken, setPasswordResetToken] = useState(() => new URLSearchParams(window.location.search).get("passwordResetToken") ?? "");
  const [test, setTest] = useState<Test | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [answers, setAnswers] = useState<Record<number, unknown>>({});
  const [practiceLocalSaveAvailable, setPracticeLocalSaveAvailable] = useState(false);
  const isOnline = useContext(OnlineStatusContext);
  const [practiceClock, setPracticeClock] = useState(0);
  const [practiceServerOffset, setPracticeServerOffset] = useState(0);
  const practiceAutoSubmitRef = useRef(false);
  const practiceSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [practiceSyncStatus, setPracticeSyncStatus] = useState<"idle" | "saving" | "saved" | "pending">("idle");
  const submitPracticeTestRef = useRef<() => Promise<void>>(async () => { });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [oauthRequest] = useState<OAuthRequestData | null>(() => readOAuthRequestFromLocation());
  const oauthMode = new URLSearchParams(window.location.search).get("connectArcTester") === "1";
  const [oauthWorking, setOauthWorking] = useState(false);
  const [oauthError, setOauthError] = useState("");
  const [oauthPassword, setOauthPassword] = useState("");
  const [oauthCode, setOauthCode] = useState("");
  const [activePage, setActivePage] = useState<StudentPage>(() => "dashboard");
  const {
    activeAnnouncements,
    notifications: studentNotifications,
    unreadNotificationCount,
    refreshNotifications,
    dismissAnnouncement,
    markNotificationRead,
    markAllNotificationsRead,
    clear: clearStudentCommunications,
  } = useStudentCommunications({
    userRole: user?.role ?? null,
    userId: user?.id ?? null,
    activePage,
    request,
    setError,
    setBusy,
  });
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (safeStorage.getItem("arctester-theme") as "light" | "dark") || "light"
  );
  const [reduceMotion, setReduceMotion] = useState(() => safeStorage.getItem("arctester-reduce-motion") === "true");
  const [showAnnouncementPopups, setShowAnnouncementPopups] = useState(() => safeStorage.getItem("arctester-show-announcement-popups") !== "false");
  const pendingExamResultNotification = studentNotifications.find((item) => item.kind === "EXAM_RESULT" && !item.readAt);


  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeStorage.setItem("arctester-theme", theme);
  }, [theme]);
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = reduceMotion ? "true" : "false";
    safeStorage.setItem("arctester-reduce-motion", String(reduceMotion));
  }, [reduceMotion]);
  function updateAnnouncementPopups(value: boolean) {
    setShowAnnouncementPopups(value);
    safeStorage.setItem("arctester-show-announcement-popups", String(value));
  }


  useEffect(() => {
    if (passwordResetToken) {
      setUser(null);
      setSessionRestoring(false);
      return;
    }
    request<{ user: User }>("/auth/me")
      .then(({ user: current }) => {
        setUser(current);
        setSessionRestoring(false);
      })
      .catch(() => {
        setUser(null);
        setSessionRestoring(false);
      });
  }, [passwordResetToken]);

  useEffect(() => {
    if (!user || user.role !== "STUDENT") return;
    request("/auth/devices/register", {
      method: "POST",
      body: JSON.stringify({
        deviceName: "Web browser",
        platform: "web",
        fingerprint: getBrowserDeviceFingerprint(safeStorage),
      }),
    }).catch((cause) => setError((cause as Error).message));
    request<Bank>("/bank")
      .then(setBank)
      .catch((cause) => setError((cause as Error).message));
  }, [user]);

  // Recover a saved practice attempt after reload. The server remains the source
  // of truth for the attempt; local storage only identifies it and restores answers.
  useEffect(() => {
    if (user?.role !== "STUDENT" || test || result) return;
    const attemptId = safeStorage.getItem("arctester-active-practice-attempt");
    if (!attemptId) return;
    let cancelled = false;
    request<RestoredTest>(`/tests/${encodeURIComponent(attemptId)}`)
      .then((restored) => {
        if (cancelled || !restored || !Array.isArray(restored.questions)) return;
        const savedAnswers = safeStorage.getItem(practiceAnswersKey(attemptId));
        let answersFromStorage: Record<number, unknown> = {};
        if (savedAnswers) {
          try {
            const parsed: unknown = JSON.parse(savedAnswers);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              const validQuestions = new Map(restored.questions.map((question) => [String(question.id), question]));
              answersFromStorage = Object.fromEntries(
                Object.entries(parsed).flatMap(([questionId, value]) => {
                  const question = validQuestions.get(questionId);
                  if (!question || !validPracticeAnswer(question, value)) {
                    return [];
                  }
                  return [[Number(questionId), value] as const];
                }),
              );
            }
          } catch {
            safeStorage.removeItem(practiceAnswersKey(attemptId));
          }
        }
        const answersFromServer = Object.fromEntries(
          (Array.isArray(restored.saved) ? restored.saved : [])
            .flatMap((answer) => {
              const response = answer.response !== undefined ? answer.response : answer.selectedIndex;
              const question = restored.questions.find((item) => item.id === answer.questionId);
              return question && response !== null && validPracticeAnswer(question, response) ? [[answer.questionId, response] as const] : [];
            }),
        );
        const mergedAnswers = { ...answersFromServer, ...answersFromStorage };
        setAnswers(mergedAnswers);
        setPracticeLocalSaveAvailable(safeStorage.setItem(practiceAnswersKey(attemptId), JSON.stringify(mergedAnswers)));
        setPracticeSyncStatus("idle");
        const clientNow = performance.now();
        setPracticeServerOffset(new Date(restored.serverNow).getTime() - clientNow);
        setPracticeClock(clientNow);
        practiceAutoSubmitRef.current = false;
        setTest({ ...restored, warnings: restored.warnings ?? [] });
        setActivePage("practice");
      })
      .catch((cause) => {
        if (cancelled) return;
        if (cause instanceof ApiRequestError && (cause.status === 404 || cause.status === 409)) {
          safeStorage.removeItem("arctester-active-practice-attempt");
          safeStorage.removeItem(practiceAnswersKey(attemptId));
        }
        setError(`Your previous practice attempt could not be restored: ${(cause as Error).message}`);
      });
    return () => { cancelled = true; };
  }, [user, test, result]);

  async function openStudentNotification(notification: Pick<StudentNotification, "id" | "href">) {
    await markNotificationRead(notification.id);

    // Notifications store in-app destinations, while the student workspace
    // uses local page state rather than URL-based routing.
    let destination: URL;
    try {
      destination = new URL(notification.href, window.location.origin);
    } catch {
      setError("This notification has an invalid destination.");
      return;
    }
    if (destination.origin !== window.location.origin) {
      setError("This notification points outside ArcTester and cannot be opened here.");
      return;
    }

    const path = destination.pathname.replace(/\/+$/, "") || "/";
    const destinations: Record<string, StudentPage> = {
      "/": "dashboard",
      "/dashboard": "dashboard",
      "/practice": "practice",
      "/tests": "practice",
      "/assigned-exams": "assignments",
      "/assignments": "assignments",
      "/exams": "assignments",
      "/exam": "assignments",
      "/question-bank": "question-bank",
      "/notifications": "notifications",
      "/announcements": "notifications",
      "/account": "account",
      "/settings": "account",
      "/progress": "progress",
      "/learning": "learning",
      "/lessons": "lessons",
      "/learning-summary": "learning-summary",
    };
    const page = destinations[path];
    if (!page) {
      setError("This notification's destination isn't available in the student app yet.");
      return;
    }
    setError("");
    setActivePage(page);
  }

  async function authenticateWithGoogle(credential: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ user?: User; newAccount?: boolean; email?: string; fullName?: string; twoFactorRequired?: boolean; challengeId?: string }>("/auth/google/login", {
        method: "POST",
        body: JSON.stringify({ credential }),
      });
      if (result.newAccount) {
        setEmail(result.email ?? "");
        setAcademicProfile(current => ({ ...current, fullName: result.fullName ?? current.fullName }));
        setGoogleCredential(credential);
        setGoogleProfileCompletion(true);
      } else if (result.twoFactorRequired && result.challengeId) {
        setTwoFactorChallenge(result.challengeId);
      } else if (result.user) {
        setUser(result.user);
      } else {
        throw new Error("Google sign-in response was incomplete.");
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function registerGoogleStudent(credential: string, profile: AcademicRegistration, legalAcceptance: LegalAcceptance) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ message: string }>("/auth/google/register", {
        method: "POST",
        body: JSON.stringify({ credential, profile, ...legalAcceptance }),
      });
      setGoogleProfileCompletion(false);
      setGoogleCredential("");
      setRegister(false);
      setError(result.message);
      setAcademicProfile({ fullName: "", collegeName: "", collegeCode: "", registrationNumber: "", branchName: "", branchCode: "" });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function closeGoogleProfileCompletion() {
    setGoogleProfileCompletion(false);
    setGoogleCredential("");
  }

  async function authenticate(captchaToken?: string, legalAcceptance?: LegalAcceptance) {
    setBusy(true);
    setError("");
    // Keep the connection/creation animation visible for a deliberate 5 seconds
    // while the real API request runs in parallel. Never fake a successful response.
    const animationMinimum = new Promise<void>((resolve) => window.setTimeout(resolve, 5000));
    try {
      if (register) {
        const [registrationResult] = await Promise.all([
          request<{ message: string; emailVerificationRequired?: boolean }>("/auth/register", {
            method: "POST",
            body: JSON.stringify({ email, password, ...academicProfile, captchaToken, ...legalAcceptance }),
          }),
          animationMinimum,
        ]);
        setRegister(false);
        if (registrationResult.emailVerificationRequired) setEmailVerificationPendingEmail(email);
        setError(registrationResult.message || "Account submitted for administrator approval.");
      } else {
        const [session] = await Promise.all([
          request<{ user?: User; twoFactorRequired?: boolean; challengeId?: string }>("/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          }),
          animationMinimum,
        ]);
        if (session.twoFactorRequired && session.challengeId) setTwoFactorChallenge(session.challengeId);
        else if (session.user) setUser(session.user);
        else throw new Error("Sign-in response was incomplete.");
      }
      setPassword("");
    } catch (cause) {
      await animationMinimum;
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordReset(emailAddress: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ message: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email: emailAddress }),
      });
      setError(result.message);
    } catch {
      setError("If an account with that email exists, a password reset link will be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmailAddress(emailAddress: string, code: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ message: string }>("/auth/email-verification/verify", {
        method: "POST",
        body: JSON.stringify({ email: emailAddress, code }),
      });
      setEmailVerificationPendingEmail("");
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.delete("verifyEmail");
      currentUrl.searchParams.delete("email");
      window.history.replaceState({}, "", currentUrl.pathname + currentUrl.search + currentUrl.hash);
      setError(result.message);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resendEmailVerification(emailAddress: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ message: string }>("/auth/email-verification/resend", {
        method: "POST",
        body: JSON.stringify({ email: emailAddress }),
      });
      setError(result.message);
    } catch {
      setError("If that account needs verification, a new code will be sent.");
    } finally {
      setBusy(false);
    }
  }

  function cancelEmailVerification() {
    setEmailVerificationPendingEmail("");
    setError("");
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.delete("verifyEmail");
    currentUrl.searchParams.delete("email");
    window.history.replaceState({}, "", currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }

  async function completePasswordReset(token: string, newPassword: string, code: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ message: string }>("/auth/password-reset/complete", {
        method: "POST",
        body: JSON.stringify({ token, newPassword, ...(code ? { code } : {}) }),
      });
      setPasswordResetToken("");
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.delete("passwordResetToken");
      window.history.replaceState({}, "", currentUrl.pathname + currentUrl.search + currentUrl.hash);
      setPassword("");
      setError(result.message);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function completeTwoFactor(challengeId: string, code: string) {
    setBusy(true); setError("");
    try {
      const session = await request<{ user: User }>("/auth/login/2fa", { method: "POST", body: JSON.stringify({ challengeId, code }) });
      setUser(session.user); setTwoFactorChallenge(""); setPassword("");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function authenticateWithPasskey() {
    setBusy(true); setError("");
    try {
      if (!email.trim()) throw new Error("Enter your email address first.");
      if (!navigator.credentials) throw new Error("Passkeys are not supported by this browser.");
      const options = await request<{ challengeId: string; publicKey: { challenge: string; rpId: string; allowCredentials: { type: "public-key"; id: string; transports?: AuthenticatorTransport[] }[]; timeout: number; userVerification: UserVerificationRequirement } }>("/auth/passkeys/login/options", { method: "POST", body: JSON.stringify({ email }) });
      const publicKey: PublicKeyCredentialRequestOptions = { ...options.publicKey, challenge: toWebAuthnBufferSource(base64UrlToBytes(options.publicKey.challenge)), allowCredentials: options.publicKey.allowCredentials.map(item => ({ ...item, id: toWebAuthnBufferSource(base64UrlToBytes(item.id)) })) };
      const credential = await navigator.credentials.get({ publicKey }) as PublicKeyCredential | null;
      if (!credential) throw new Error("Passkey sign-in was cancelled.");
      const response = credential.response as AuthenticatorAssertionResponse;
      const session = await request<{ user: User }>("/auth/passkeys/login/verify", { method: "POST", body: JSON.stringify({ challengeId: options.challengeId, credentialId: bytesToBase64Url(credential.rawId), clientDataJSON: bytesToBase64Url(response.clientDataJSON), authenticatorData: bytesToBase64Url(response.authenticatorData), signature: bytesToBase64Url(response.signature) }) });
      setUser(session.user);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function startTest(mode: "mock" | "practice" | "mistakes", subject?: string, practiceConfig?: PracticeConfig) {
    if (mode === "practice" && !subject && (!practiceConfig || practiceConfig.subjects.length === 0)) {
      setError("Select at least one subject before creating your practice paper.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      let config = practiceConfig;
      let countAdjustment = "";
      if (mode === "practice" && !subject && config) {
        const freshBank = await request<Bank>("/bank");
        setBank(freshBank);
        const rows = Array.isArray(freshBank?.subjects) ? freshBank.subjects : [];
        const selectedNames = [...new Set(config.subjects)];
        const missing = selectedNames.filter((name) => !rows.some((row) => row.subject === name));
        if (missing.length) throw new Error("These selected subjects are no longer in the question bank: " + missing.join(", ") + ". Refresh and choose again.");
        const availableCount = selectedNames.reduce((total, name) => {
          const row = rows.find((item) => item.subject === name);
          if (!row) return total;
          const filters = config!.topicFilters.filter((filter) => filter.subject === name);
          if (!filters.length) return total + Number(row.count ?? 0);
          const matchingTopics = filters.map((filter) => row.topics?.find((topic) => topic.topic === filter.topic)).filter(Boolean);
          return total + matchingTopics.reduce((sum, topic) => sum + Number(topic?.count ?? 0), 0);
        }, 0);
        if (availableCount <= 0) throw new Error("No approved questions match the selected subject/topic filters. Clear a topic filter or ask an administrator to add questions to that topic.");
        if (config.count > availableCount) {
          countAdjustment = "Your filters match " + availableCount + " question(s), so this paper was reduced to the available question count.";
          config = { ...config, count: availableCount };
          setPracticeQuestionCount(availableCount);
        }
      }
      const body = {
        mode,
        ...(subject ? { subject } : {}),
        ...(config ? { subjects: config.subjects, topicFilters: config.topicFilters, count: config.count, difficulty: config.difficulty, durationMinutes: config.durationMinutes, questionTypes: config.questionTypes } : mode === "practice" ? { count: 10 } : {}),
      };
      const created = await request<Test>("/tests", { method: "POST", body: JSON.stringify(body) });
      const previousAttemptId = safeStorage.getItem("arctester-active-practice-attempt");
      if (previousAttemptId) safeStorage.removeItem(practiceAnswersKey(previousAttemptId));
      const clientNow = performance.now();
      setPracticeServerOffset(new Date(created.serverNow ?? new Date().toISOString()).getTime() - clientNow);
      setPracticeClock(clientNow);
      setTest({ ...created, warnings: [...(Array.isArray(created.warnings) ? created.warnings : []), ...(countAdjustment ? [countAdjustment] : [])] });
      setActivePage("practice");
      practiceAutoSubmitRef.current = false;
      safeStorage.setItem("arctester-active-practice-attempt", String(created.attemptId));
      setPracticeLocalSaveAvailable(safeStorage.setItem(practiceAnswersKey(created.attemptId), "{}"));
      setPracticeSyncStatus("idle");
      setAnswers({});
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function createStudentPracticePaper() {
    void startTest("practice", undefined, buildPracticeConfig(practiceSubjects, practiceTopicKeys, practiceQuestionCount, practiceDifficulty, practiceDurationMinutes, practiceQuestionTypes));
  }

  function selectPracticeAnswer(questionId: number, response: unknown) {
    if (!test) return;
    const next = { ...answers, [questionId]: response };
    setAnswers(next);
    const saved = safeStorage.setItem(practiceAnswersKey(test.attemptId), JSON.stringify(next));
    setPracticeLocalSaveAvailable(saved);
    if (!saved) {
      setError("Browser storage is unavailable. Keep this tab open and submit your practice test before closing it.");
    }
  }

  async function submitTest() {
    if (!test) return;
    setBusy(true);
    setError("");
    try {
      const submitted = await request<{ result?: Result }>(`/tests/${test.attemptId}/submit`, {
        method: "POST",
        body: JSON.stringify({
          answers: test.questions.map((question) => ({
            questionId: question.id,
            response: answers[question.id] ?? null,
          })),
        }),
      });
      const fullResult = submitted.result ?? await request<Result>(`/tests/${test.attemptId}/result`);
      setResult(fullResult);
      setPracticeLocalSaveAvailable(false);
      setPracticeSyncStatus("idle");
      safeStorage.removeItem("arctester-active-practice-attempt");
      safeStorage.removeItem(practiceAnswersKey(test.attemptId));
      setTest(null);
    } catch (cause) {
      try {
        const recovered = await request<Result>(`/tests/${test.attemptId}/result`);
        setResult(recovered);
        setPracticeLocalSaveAvailable(false);
        setPracticeSyncStatus("idle");
        safeStorage.removeItem("arctester-active-practice-attempt");
        safeStorage.removeItem(practiceAnswersKey(test.attemptId));
        setTest(null);
      } catch {
        setError((cause as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  submitPracticeTestRef.current = submitTest;

  // Debounce answer sync and serialize requests so stale snapshots cannot overwrite newer edits.
  // Offline answers remain in local storage; changing back online automatically retries them.
  useEffect(() => {
    if (!test || result || !isOnline || !practiceLocalSaveAvailable) return;
    const attemptId = test.attemptId;
    const snapshot = test.questions.map((question) => ({
      questionId: question.id,
      response: answers[question.id] ?? null,
    }));
    const timer = window.setTimeout(() => {
      setPracticeSyncStatus("saving");
      practiceSyncQueueRef.current = practiceSyncQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          await request(`/tests/${attemptId}/answers`, {
            method: "PUT",
            body: JSON.stringify({ answers: snapshot }),
          });
          setPracticeSyncStatus("saved");
        })
        .catch(() => setPracticeSyncStatus("pending"));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [test, result, answers, isOnline, practiceLocalSaveAvailable]);

  // Synchronize saved answers when the same practice attempt is open in another tab.
  useEffect(() => {
    if (!test || result) return;
    const answerKey = practiceAnswersKey(test.attemptId);
    const validQuestions = new Map(test.questions.map((question) => [String(question.id), question]));
    const onStorage = (event: StorageEvent) => {
      if (event.key !== answerKey || !event.newValue) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        const incoming = Object.fromEntries(
          Object.entries(parsed).flatMap(([questionId, value]) => {
            const question = validQuestions.get(questionId);
            if (!question || !validPracticeAnswer(question, value)) {
              return [];
            }
            return [[Number(questionId), Number(value)] as const];
          }),
        );
        setAnswers((current) => ({ ...current, ...incoming }));
      } catch {
        // Ignore malformed updates from another tab; local answers remain usable.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [test, result]);

  // Keep practice/mock timers monotonic and synchronize them to the API clock.
  useEffect(() => {
    if (!test || result || !test.deadline) return;
    setPracticeClock(performance.now());
    const timer = window.setInterval(() => setPracticeClock(performance.now()), 1000);
    const onVisibilityChange = () => setPracticeClock(performance.now());
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [test, result]);

  const practiceDeadline = test?.deadline ? new Date(test.deadline).getTime() : Number.POSITIVE_INFINITY;
  const practiceRemainingSeconds = getRemainingPracticeSeconds(practiceDeadline, practiceClock, practiceServerOffset);

  useEffect(() => {
    if (!test || result || practiceRemainingSeconds === null ||
      practiceRemainingSeconds > 0 || practiceAutoSubmitRef.current || busy) return;
    practiceAutoSubmitRef.current = true;
    void submitPracticeTestRef.current();
  }, [test, result, practiceRemainingSeconds, busy]);

  function clearLocalAuthenticatedState() {
    setUser(null);
    setBank(null);
    const activePracticeId = safeStorage.getItem("arctester-active-practice-attempt");
    if (activePracticeId) safeStorage.removeItem(practiceAnswersKey(activePracticeId));
    safeStorage.removeItem("arctester-active-practice-attempt");
    setTest(null);
    setResult(null);
    setAnswers({});
    setPracticeLocalSaveAvailable(false);
    setPracticeSyncStatus("idle");
    clearStudentCommunications();
    setPracticeSubjects([]);
    setPracticeTopicKeys([]);
    setPracticeQuestionCount(20);
    setPracticeDifficulty("any");
    setError("");
    setActivePage("dashboard");
    setBusy(false);
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await request("/auth/logout", { method: "POST" });
    } catch (cause) {
      setError(`Secure sign-out failed. Your server session may still be active. ${(cause as Error).message}`);
      setBusy(false);
      return;
    }
    clearLocalAuthenticatedState();
  }

  function completeProfileReauthentication() {
    // The profile endpoint has already revoked server sessions and expired the HttpOnly cookie.
    // Do not make another authenticated request using the revoked session.
    clearLocalAuthenticatedState();
  }

  async function denyOAuthConnection() {
    if (!oauthRequest) return;
    setOauthWorking(true);
    setOauthError("");
    try {
      const result = await request<{ redirectUrl: string }>("/oauth/authorize/deny", {
        method: "POST",
        body: JSON.stringify({ ...oauthRequest, approved: false }),
      });
      if (!safeChatGptRedirect(result.redirectUrl)) throw new Error("ArcTester rejected an unsafe OAuth redirect.");
      window.location.assign(result.redirectUrl);
    } catch (cause) {
      setOauthError((cause as Error).message || "Unable to cancel this connection safely.");
      setOauthWorking(false);
    }
  }

  async function approveOAuthConnection() {
    if (!oauthRequest) return;
    if (!oauthPassword.trim()) {
      setOauthError("Enter your ArcTester password to confirm this connection.");
      return;
    }
    setOauthWorking(true);
    setOauthError("");
    try {
      await request("/auth/reauthenticate", {
        method: "POST",
        body: JSON.stringify({ password: oauthPassword, ...(oauthCode.trim() ? { code: oauthCode.trim() } : {}) }),
      });
      const result = await request<{ redirectUrl: string }>("/oauth/authorize/approve", {
        method: "POST",
        body: JSON.stringify({ ...oauthRequest, approved: true }),
      });
      if (!safeChatGptRedirect(result.redirectUrl)) throw new Error("ArcTester rejected an unsafe OAuth redirect.");
      window.location.assign(result.redirectUrl);
    } catch (cause) {
      setOauthError((cause as Error).message || "Unable to authorize this connection.");
      setOauthWorking(false);
    }
  }

  if (sessionRestoring) return <AppSplash visible />;

  if (oauthMode && !oauthRequest) {
    return <div className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <section className="panel" style={{ width: "min(100%, 520px)", padding: 28 }}>
        <p className="eyebrow">SECURE CONNECTION</p>
        <h1>Invalid connection request</h1>
        <p>This ArcTester OAuth request is missing required details or has been changed. Return to ChatGPT and start connecting again.</p>
      </section>
    </div>;
  }

  if (!user) {
    return (
      <AuthScreen
        email={email}
        password={password}
        register={register}
        academicProfile={academicProfile}
        onAcademicChange={(field, value) => setAcademicProfile((current) => ({ ...current, [field]: value }))}
        busy={busy}
        error={error}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onRegisterChange={(value) => { setRegister(value); setTwoFactorChallenge(""); }}
        onAuthenticate={(captchaToken, legalAcceptance) => void authenticate(captchaToken, legalAcceptance)}
        onCaptchaLoad={loadRegistrationCaptcha}
        twoFactorChallenge={twoFactorChallenge}
        onCompleteTwoFactor={(challengeId, code) => void completeTwoFactor(challengeId, code)}
        onPasskeyAuthenticate={() => void authenticateWithPasskey()}
        emailVerificationPending={Boolean(emailVerificationPendingEmail)}
        onVerifyEmail={(emailAddress, code) => void verifyEmailAddress(emailAddress, code)}
        onResendEmailVerification={(emailAddress) => void resendEmailVerification(emailAddress)}
        onCancelEmailVerification={cancelEmailVerification}
        passwordResetToken={passwordResetToken}
        onRequestPasswordReset={(emailAddress) => void requestPasswordReset(emailAddress)}
        onResetPassword={(token, newPassword, code) => void completePasswordReset(token, newPassword, code)}
        googleClientId={import.meta.env.GOOGLE_CLIENT_ID}
        onGoogleAuthenticate={(credential) => void authenticateWithGoogle(credential)}
        googleProfileCompletion={googleProfileCompletion}
        googleCredential={googleCredential}
        onGoogleRegister={(credential, profile, legalAcceptance) => void registerGoogleStudent(credential, profile, legalAcceptance)}
        onGoogleProfileClose={closeGoogleProfileCompletion}
      />
    );
  }

  if (oauthRequest) {
    const expectedRole = oauthRequest.resource === "https://arctester.onrender.com/mcp/admin" ? "ADMIN" : "STUDENT";
    const roleMatches = user.role === expectedRole;
    const scopes = (oauthRequest.scope || "").split(/\s+/).filter(Boolean);
    let clientLabel = "ChatGPT";
    try { clientLabel = new URL(oauthRequest.client_id).hostname; } catch { /* Server validates client metadata before approval. */ }
    return <div className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <main className="panel" style={{ width: "min(100%, 560px)", padding: 28, boxSizing: "border-box" }}>
        <p className="eyebrow">ARCTESTER · SECURE CONNECTION</p>
        <h1 style={{ marginTop: 8 }}>Connect ArcTester to ChatGPT</h1>
        <p><strong>{clientLabel}</strong> is requesting access to your {expectedRole === "ADMIN" ? "administrator" : "student"} ArcTester account.</p>
        {!roleMatches ? <div className="error" role="alert" style={{ padding: 12, margin: "16px 0" }}>This connection requires an approved {expectedRole.toLowerCase()} account. You are signed in as {user.role.toLowerCase()}. Switch accounts or cancel.</div> : null}
        <section style={{ margin: "20px 0", padding: 16, border: "1px solid var(--border, #d1d5db)", borderRadius: 12 }}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Requested permissions</h2>
          {scopes.length ? <ul style={{ paddingLeft: 22, marginBottom: 0 }}>{scopes.map(scope => <li key={scope} style={{ margin: "7px 0", overflowWrap: "anywhere" }}>{scope.replace(/:/g, " · ")}</li>)}</ul> : <p>No permissions were listed. The server will validate the request before granting access.</p>}
        </section>
        <p className="muted">Confirm your identity before allowing access. If authenticator verification is enabled on your account, enter the current code too.</p>
        <label htmlFor="oauth-password" style={{ display: "block", fontWeight: 600, marginTop: 16 }}>ArcTester password</label>
        <input id="oauth-password" type="password" autoComplete="current-password" value={oauthPassword} onChange={event => setOauthPassword(event.target.value)} disabled={oauthWorking} style={{ width: "100%", boxSizing: "border-box", marginTop: 6 }} />
        <label htmlFor="oauth-code" style={{ display: "block", fontWeight: 600, marginTop: 12 }}>Authenticator code (if enabled)</label>
        <input id="oauth-code" inputMode="numeric" autoComplete="one-time-code" value={oauthCode} onChange={event => setOauthCode(event.target.value)} disabled={oauthWorking} style={{ width: "100%", boxSizing: "border-box", marginTop: 6 }} />
        {oauthError ? <p className="error" role="alert" style={{ marginTop: 14 }}>{oauthError}</p> : null}
        <div style={{ display: "flex", gap: 12, marginTop: 22, flexWrap: "wrap" }}>
          <button className="primary" type="button" disabled={oauthWorking || !roleMatches || !oauthPassword.trim()} onClick={() => void approveOAuthConnection()}>{oauthWorking ? "Confirming…" : "Confirm identity & Allow"}</button>
          <button type="button" disabled={oauthWorking} onClick={() => void denyOAuthConnection()}>Cancel</button>
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 18 }}>You can revoke this connection later from ArcTester’s MCP connections or key management.</p>
      </main>
    </div>;
  }

  if (user.role === "ADMIN") {
    return <AdminWorkspace
      email={user.email}
      theme={theme}
      setTheme={setTheme}
      signOut={signOut}
    />;
  }

  return (
    <div className="app-shell student-shell">
      <StudentNavigation
        activePage={activePage}
        setActivePage={setActivePage}
        unreadNotificationCount={unreadNotificationCount}
        reduceMotion={reduceMotion}
        onOpenNotifications={() => setActivePage("notifications")}
        theme={theme}
        onToggleTheme={() => setTheme((current) => current === "light" ? "dark" : "light")}
        email={user.email}
        busy={busy}
        onSignOut={signOut}
      />

      <main className={`main-content page-enter ${theme === "dark" ? "dark" : ""}`} key={activePage}>
        <OnlineStatusBanner />
        {activePage === "about" ? (
          <StudentAbout />
        ) : activePage === "account" ? (
          <StudentAccountSettings
            page={activePage}
            email={user.email}
            userId={user.id}
            role={user.role}
            fullName={user.fullName}
            registrationNumber={user.registrationNumber}
            collegeName={user.collegeName}
            collegeCode={user.collegeCode}
            postalPin={user.postalPin}
            branchName={user.branchName}
            branchCode={user.branchCode}
            theme={theme}
            onThemeChange={setTheme}
            reduceMotion={reduceMotion}
            onReduceMotionChange={setReduceMotion}
            showAnnouncementPopups={showAnnouncementPopups}
            onShowAnnouncementPopupsChange={updateAnnouncementPopups}
            busy={busy}
            onSignOut={signOut}
            onProfileChanged={completeProfileReauthentication}
          />
        ) : activePage === "assignments" ? (
          <StudentAssignedExams />
        ) : activePage === "practice" && test ? (
          <StudentPracticeSession
            test={test}
            answers={answers}
            remainingSeconds={practiceRemainingSeconds}
            busy={busy}
            isOnline={isOnline}
            localSaveAvailable={practiceLocalSaveAvailable}
        syncStatus={practiceSyncStatus}
            onLeave={() => setActivePage("dashboard")}
            onSelectAnswer={selectPracticeAnswer}
            onSubmit={() => void submitTest()}
          />
        ) : activePage === "practice" && result ? (
          <StudentPracticeResults result={result} onBack={() => setResult(null)}  />
        ) : activePage === "notifications" ? (
          <StudentNotificationsInbox
            items={studentNotifications}
            onRefresh={() => void refreshNotifications().catch((cause) => setError((cause as Error).message))}
            onRead={(id) => void markNotificationRead(id)}
            onMarkAllRead={() => void markAllNotificationsRead()}
            onOpen={(id) => void openStudentNotification(id)}
            onBack={() => setActivePage("dashboard")}
          />
        ) : activePage === "history" ? (
          <StudentPracticeHistory />
        ) : activePage === "ai-practice" ? (
          <StudentMcpAssistant />
        ) : activePage === "progress" ? (
          <StudentProgress />
        ) : activePage === "analytics" ? (
          <StudentAnalytics setActivePage={(page: string) => setActivePage(page as StudentPage)} />
        ) : activePage === "rewards" ? (
          <StudentGamification />
        ) : activePage === "mastery" ? (
          <StudentMastery />
        ) : activePage === "materials" ? (
          <StudentMaterials setActivePage={(page: string) => setActivePage(page as StudentPage)} />
        ) : activePage === "coming-soon" || activePage === "path" || activePage === "lessons" || activePage === "learning-summary" || activePage === "learning" || activePage === "concepts" || activePage === "rewards" || activePage === "mastery" ? (
          <StudentComingSoon />
        ) : (
          <>
            <StudentDashboardWelcome visible={activePage === "dashboard"} onNavigate={setActivePage} questionCount={bank?.total ?? 0} subjectCount={bank?.subjects.length ?? 0} />
            {activePage === "dashboard" ? <DashboardProgressSummary onOpenProgress={() => setActivePage("progress")} /> : null}
            {activePage === "dashboard" && test ? (
              <StudentPracticeResumePreview
                answeredCount={Object.keys(answers).length}
                totalQuestions={test.questions.length}
                onResume={() => setActivePage("practice")}
              />
            ) : null}
            <StudentQuestionBankStats bank={bank} visible={activePage === "dashboard"} />
            <section className="student-practice-area" hidden={activePage !== "practice"} id="practice">
              <div className="section-head practice-area-heading">
                <div>
                  <p className="eyebrow">PRACTICE WORKSPACE</p>
                  <h2>Build your next practice session</h2>
                  <p className="muted">Choose a subject, shape your paper, and jump into focused practice.</p>
                </div>
                <span className="practice-area-pill">PERSONALIZED PRACTICE</span>
              </div>
              <div className="practice-builder-grid">
                <article className="panel practice-builder">
                  <div className="practice-builder-title"><div><span className="action-icon">◎</span><p className="practice-builder-kicker">BUILD A PAPER</p><h3>Create your question paper</h3><p className="muted">Choose subjects first. Topic selection is optional and only filters the subjects you choose.</p></div><span className="status status-used">CUSTOM PAPER</span></div>
                  <StudentPracticeSubjectTopicFilters
                    subjects={bank?.subjects ?? []}
                    showEmptyMessage={!bank || bank.subjects.length === 0}
                    selectedSubjects={practiceSubjects}
                    selectedTopicKeys={practiceTopicKeys}
                    onSubjectsChange={setPracticeSubjects}
                    onTopicKeysChange={setPracticeTopicKeys}
                    onError={setError}
                  />
                  <StudentPracticePaperConfiguration
                    selectedSubjects={practiceSubjects}
                    questionCount={practiceQuestionCount}
                    difficulty={practiceDifficulty}
                    durationMinutes={practiceDurationMinutes}
                    onDurationChange={setPracticeDurationMinutes}
                    questionTypes={practiceQuestionTypes}
                    onQuestionTypesChange={setPracticeQuestionTypes}
                    onQuestionCountChange={setPracticeQuestionCount}
                    onDifficultyChange={setPracticeDifficulty}
                  />
                  <div className="practice-builder-footer"><span className="muted">Your paper will use your selected filters.</span><button className="primary" disabled={busy || practiceSubjects.length === 0 || !bank?.total} onClick={createStudentPracticePaper}>{busy ? "Building paper…" : "Create " + practiceQuestionCount + "-question paper"}</button></div>
                </article>
                <StudentPracticeQuickActions
                  disabled={busy}
                  onStartMock={() => void startTest("mock")}
                  onReviewMistakes={() => void startTest("mistakes")}
                />
              </div>
            </section>
            {activePage === "practice" ? <StudentSavedPracticeExams /> : null}
            <StudentQuestionBankBrowser
              subjects={bank?.subjects ?? []}
              visible={activePage === "question-bank"}
              disabled={busy}
              onChooseSubject={(subject) => void startTest("practice", subject)}
            />
          </>
        )}

      </main>
      {showAnnouncementPopups && activeAnnouncements[0] && (
        <StudentAnnouncementDialog
          announcement={activeAnnouncements[0]}
          onAcknowledge={(id) => void dismissAnnouncement(id)}
        />
      )}
      {showAnnouncementPopups && !activeAnnouncements[0] && pendingExamResultNotification && (
        <StudentAnnouncementDialog
          variant="exam-result"
          announcement={{
            id: pendingExamResultNotification.id,
            title: pendingExamResultNotification.title,
            message: pendingExamResultNotification.message,
            expiresAt: pendingExamResultNotification.expiresAt,
          }}
          onAcknowledge={(id) => void markNotificationRead(id)}
        />
      )}
      <div className="toast-container">
        <Toast open={Boolean(error)} message={error} onClose={() => setError("")} tone="error" duration={5500} />
      </div>
    </div>
  );
}
