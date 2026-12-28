import { test, expect, type Page } from "@playwright/test";

const E2E_STUDENT_PASSWORD = ["Student", "Pass", "123!"].join("");

const API_BASE = "http://localhost:4000";

/** Helper: make an authenticated API request */
async function apiRequest(page: Page, path: string, method = "GET", body?: Record<string, unknown>, cookie?: string, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = {};
  if (cookie) headers["Cookie"] = cookie;
  if (body) headers["Content-Type"] = "application/json";
  Object.assign(headers, extraHeaders);
  const res = await page.request.fetch(`${API_BASE}${path}`, {
    method,
    headers,
    data: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status(),
    json: await res.json().catch(() => ({})),
    headers: res.headers(),
  };
}

/** Helper: login via API and return session cookie */
async function loginApi(page: Page, email: string, password: string): Promise<string> {
  const res = await page.request.fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    data: JSON.stringify({ email, password }),
  });
  if (!res.ok()) throw new Error(`E2E login failed for ${email} (${res.status()}): ${await res.text()}`);
  const setCookie = res.headers()["set-cookie"] || res.headers()["Set-Cookie"] || "";
  const cookie = Array.isArray(setCookie) ? setCookie[0]?.split(";")[0] || "" : setCookie.split(";")[0] || "";
  if (!cookie) throw new Error(`E2E login for ${email} did not return a session cookie.`);
  return cookie;
}

/** Helper: login via UI */
async function loginUi(page: Page, email: string, password: string) {
  // API setup uses the page request context; remove its cookie before exercising the UI login.
  await page.context().clearCookies();
  await page.goto("/");
  await page.waitForSelector('input[type="email"]', { timeout: 10000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button:has-text("Sign in")');
  // On mobile, the desktop sidebar is intentionally hidden and ArcDock is the primary navigation.
  await page.getByRole("button", { name: "Open ArcDock" }).waitFor({ state: "visible", timeout: 15000 });
}

/** Setup a student account against the seeded question bank. */
async function setupStudent(page: Page) {
  const adminCookie = await loginApi(page, "admin@arctester.test", "ArcTester-CI-Admin-2026!");
  if (!adminCookie) throw new Error("E2E administrator login failed.");

  // Check that the seeded question bank is available for practice.
  const catalog = await apiRequest(page, "/admin/question-bank?pageSize=200", "GET", undefined, adminCookie);
  if (catalog.status !== 200 || !Array.isArray(catalog.json.questions) || catalog.json.questions.length === 0) {
    throw new Error(`The seeded question bank is empty or unavailable (${catalog.status}): ${JSON.stringify(catalog.json)}`);
  }
  const question = catalog.json.questions[0] as { id: number; subject: string };
  if (!Number.isSafeInteger(question.id) || !question.subject) throw new Error("Seeded question fixture is invalid.");

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const studentEmail = `student-${suffix}@arctester.test`;
  const registrationNumber = "24010-CM-" + String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  const register = await apiRequest(page, "/auth/register", "POST", {
    email: studentEmail,
    password: E2E_STUDENT_PASSWORD,
    adultAttestation: true,
    termsAccepted: true,
    privacyConsent: true,
    termsVersion: "2026-11-27-v3",
    privacyNoticeVersion: "2026-11-27-v3",
    consentNoticeVersion: "2026-11-27-v3",
    ageGateVersion: "2026-11-27-v3",
    fullName: "E2E Student",
    collegeName: "Andhra Polytechnic, Kakinada",
    collegeCode: "010",
    registrationNumber,
    postalPin: "533001",
    branchName: "Computer Engineering (CME)",
    branchCode: "CM",
  }, undefined, { "x-arctester-client": "mobile" });
  if (register.status !== 201) throw new Error(`E2E student registration failed: ${JSON.stringify(register.json)}`);
  const studentId = register.json.user?.id;
  if (!Number.isSafeInteger(studentId)) throw new Error("E2E registration did not return the student ID.");
  const verification = await apiRequest(page, "/auth/email-verification/verify", "POST", { email: studentEmail, code: "123456" });
  if (verification.status !== 200) throw new Error(`E2E email verification failed: ${JSON.stringify(verification.json)}`);
  await loginApi(page, studentEmail, E2E_STUDENT_PASSWORD);
  return { studentEmail, subjectName: question.subject };
}

test.describe("Student Practice Flow", () => {
  test("student can create, take, and submit a practice test", async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 390, height: 844 });
    const { studentEmail } = await setupStudent(page);

    // Login as student through UI
    await loginUi(page, studentEmail, E2E_STUDENT_PASSWORD);

    // Should be on dashboard with the mobile ArcDock available.
    await expect(page.getByRole("button", { name: "Open ArcDock" })).toBeVisible();

    // The actual student route must reach the lesson library even on an empty bank.
    await page.getByRole("button", { name: "Open ArcDock" }).click();
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page.getByRole("button", { name: "Lessons", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Lesson library" })).toBeVisible();
    await expect(page.getByLabel("Search lessons")).toBeVisible();
    await expect(page.getByText("No published lessons are available yet.", { exact: false })).toBeVisible();

    // Navigate to practice through the nested web ArcDock.
    await page.getByRole("button", { name: "Open ArcDock" }).click();
    await page.getByRole("button", { name: "Exams" }).click();
    await page.getByRole("button", { name: "Practice", exact: true }).click();

    const library = page.locator('.saved-practice-exams');
    await expect(library).toBeVisible();
    const createCard = library.locator(':scope > article.panel').first();
    expect(await createCard.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(16);
    expect(await createCard.locator('.row').evaluate((el) => getComputedStyle(el).flexDirection)).toBe('column');

    // Select a seeded subject and request one question so the test does not
    // depend on the size or distribution of the CI starter question bank.
    const subjectChoices = page.locator(".practice-subject-choice");
    await expect(subjectChoices.first()).toBeVisible();
    await subjectChoices.first().click();
    await page.getByLabel("Number of questions").fill("1");

    // Create practice paper
    await page.getByRole("button", { name: "Create 1-question paper" }).click();

    // Confirm the practice engine actually opened a question, not just that
    // generic navigation controls remain on screen.
    await expect(page.locator(".question-card").first()).toBeVisible({ timeout: 15000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const examLayout = page.locator(".exam-layout");
    expect(await examLayout.evaluate((element) => {
      const style = getComputedStyle(element);
      return { display: style.display, direction: style.flexDirection };
    })).toEqual({ display: "flex", direction: "column" });
    const sectionGaps = await examLayout.evaluate((element) => {
      const children = [...element.children];
      return children.slice(1).map((child, index) =>
        child.getBoundingClientRect().top - children[index].getBoundingClientRect().bottom
      );
    });
    expect(sectionGaps.every((gap) => gap >= 0 && gap <= 18)).toBe(true);

    // Shared exam controls must stay in document flow and remain comfortably tappable.
    const examFooter = page.locator(".exam-layout-footer");
    await expect(examFooter).toBeVisible();
    expect(await examFooter.evaluate((element) => getComputedStyle(element).position)).toBe("static");
    expect(await page.locator(".exam-layout-submit").evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
    const questionPalette = page.locator(".exam-question-navigation");
    await expect(questionPalette.locator("summary")).toBeVisible();
    const questionPaletteWrapper = questionPalette.locator("xpath=..");
    expect(await questionPaletteWrapper.evaluate((element) => getComputedStyle(element).borderWidth)).toBe("0px");
    expect(await questionPaletteWrapper.evaluate((element) => parseFloat(getComputedStyle(element).paddingTop))).toBeLessThanOrEqual(12);
    await questionPalette.locator("summary").click();
    expect(await page.locator(".exam-question-number").first().evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(36);


    // Answer the first question and submit; missing controls must fail the test.
    const options = page.locator(".question-card .option");
    await expect(options.first()).toBeVisible();
    await options.first().click();

    page.on("dialog", async (dialog) => { await dialog.accept(); });
    await page.getByRole("button", { name: "Submit practice" }).click();
    await expect(page.getByRole("heading", { name: "Your result" })).toBeVisible({ timeout: 15000 });
  });
});

test.describe("Full Mock Test", () => {
  test("blocks a full mock when the approved question bank is incomplete", async ({ page }) => {
    test.setTimeout(60000);
    const { studentEmail } = await setupStudent(page);
    await loginUi(page, studentEmail, E2E_STUDENT_PASSWORD);

    await expect(page.getByRole("button", { name: "Open ArcDock" })).toBeVisible();
    await page.getByRole("button", { name: "Open ArcDock" }).click();
    await page.getByRole("button", { name: "Exams" }).click();
    await page.getByRole("button", { name: "Practice", exact: true }).click();
    await page.getByRole("button", { name: "Start mock test" }).click();

    // CI intentionally seeds a small starter bank. A full mock must fail closed
    // with a clear readiness message rather than silently launching fewer items.
    const error = page.locator(".toast-error");
    await expect(error).toContainText("A full AP ECET mock requires all 200 questions", { timeout: 15000 });
    await expect(page.locator(".question-card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Submit answers" })).toHaveCount(0);
  });
});

test("admin keeps the login session in Question bank and Lesson Studio on a phone", async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  await page.locator('input[type="email"]').fill("admin@arctester.test");
  await page.locator('input[type="password"]').fill("ArcTester-CI-Admin-2026!");
  const questions = page.waitForResponse(response =>
    response.url().startsWith(new URL("/api/admin/questions?", page.url()).href));
  await page.click('button:has-text("Sign in")');
  expect((await questions).status()).toBe(200);
  const navigate = async (name: string) => {
    await page.getByRole("button", {name: "Open admin navigation"}).click();
    await page.getByRole("navigation", {name: "Admin workspace navigation"})
      .getByRole("button", {name, exact:true}).click();
  };
  await navigate("Question bank");
  await expect(page.getByText(/questions found$/).first()).toBeVisible();
  const drafts = page.waitForResponse(response =>
    response.url() === new URL("/api/admin/lesson-drafts", page.url()).href);
  await navigate("Lesson Studio");
  expect((await drafts).status()).toBe(200);
  await expect(page.getByLabel("Search saved lessons")).toBeVisible();
  await expect(page.getByText("Sign in before using ArcTester.")).toHaveCount(0);
});
