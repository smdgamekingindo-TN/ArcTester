import { createHash, randomBytes, randomUUID } from "node:crypto";
import express, { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { badRequest, forbidden, notFound } from "./errors.js";
import { requireAuth, requireAdmin, requireRecentReauthentication, verifyJwt, type AuthedRequest } from "./auth.js";
import { importFromCsv, importFromJson } from "./importService.js";
import { QuestionInputSchema, hashQuestion, encodeOptions } from "./questions.js";
import { evaluateModelArtifacts, predictActiveModel } from "./modelInference.js";
import { getPerformanceOverview } from "./analytics.js";
import { LessonSceneSchema, LessonScriptSchema, LessonStoryboardSchema } from "./lessonGeneration.js";
import { publishLessonDraft, validateLessonAuthoringContent } from "./lessonAuthoringService.js";
import { getLessonSceneTemplate, LESSON_SCENE_TEMPLATES } from "./lessonSceneTemplates.js";

const PREFIX = "arc_admin_";
const SCOPES = ["questions:read", "questions:create", "questions:review", "papers:create", "papers:read", "papers:publish", "exams:assign", "announcements:write", "activity:read", "models:read", "models:monitoring:read", "models:dataset:create", "models:verification:read", "models:train", "models:register", "models:evaluate", "models:activate", "students:read", "students:manage", "students:review", "lessons:read", "lessons:write", "lessons:publish", "animations:write"] as const;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
type KeyContext = { id: string; userId: number; scopes: string[] };
function scope(key: KeyContext, required: string) { return key.scopes.includes(required); }
function rpcError(id: unknown, code: number, message: string) { return { jsonrpc: "2.0", id: id ?? null, error: { code, message } }; }
function rpcResult(id: unknown, value: unknown) { return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(value) }], isError: false } }; }

async function authAdminKey(db: PrismaClient, req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/)?.[1];
  if (!token) return next(forbidden("A valid administrator MCP bearer key or OAuth token is required."));
  try {
    let oauthPayload: Record<string, unknown> | null = null;
    if (!token.startsWith(PREFIX)) {
      try { oauthPayload = verifyJwt(token); }
      catch { return next(forbidden("The administrator MCP OAuth token is invalid or expired.")); }
      if (oauthPayload.mcp_oauth !== true || oauthPayload.resource !== "https://arctester.onrender.com/mcp/admin") {
        return next(forbidden("An administrator MCP OAuth token is required."));
      }
      const userId = Number(oauthPayload.sub);
      const email = String(oauthPayload.email ?? "");
      const sessionVersion = Number(oauthPayload.sv ?? -1);
      if (!Number.isSafeInteger(userId) || userId <= 0 || !email) return next(forbidden("The administrator MCP OAuth token is invalid."));
      const tokenUser = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true, accessStatus: true, sessionVersion: true } });
      if (!tokenUser || tokenUser.email !== email || tokenUser.sessionVersion !== sessionVersion || tokenUser.role !== "ADMIN" || tokenUser.accessStatus !== "APPROVED") {
        return next(forbidden("Administrator access is required."));
      }
    } else if (!/^arc_admin_[A-Za-z0-9_-]{32,}$/.test(token)) {
      return next(forbidden("A valid administrator MCP bearer key is required."));
    }
    const key = await db.adminMcpKey.findUnique({ where: { keyHash: sha(token) } });
    if (!key || key.revokedAt) return next(forbidden("This administrator MCP key is invalid or revoked."));
    const user = await db.user.findUnique({ where: { id: key.userId }, select: { role: true, accessStatus: true } });
    if (!user || user.role !== "ADMIN" || user.accessStatus !== "APPROVED") return next(forbidden("Administrator access is required."));
    await db.adminMcpKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
    (req as Request & { adminMcpKey?: KeyContext }).adminMcpKey = { id: key.id, userId: key.userId, scopes: key.scopes };
    next();
  } catch (error) { next(error); }
}
function parser(req: Request, res: Response, next: NextFunction) { express.json({ limit: "8mb" })(req, res, next); }
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + stableJson(v)).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}
function modelAuditId() { return randomBytes(16).toString("hex"); }
function safeArtifactJson(raw: string) {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const allowed = ["uri", "sha256", "framework", "inputSchema", "outputSchema", "metrics", "version", "algorithm"];
    return Object.fromEntries(allowed.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
  } catch { return {}; }
}

export function adminMcpRouter(db: PrismaClient): Router {
  const router = Router();
  router.get("/admin/mcp-keys", requireAuth, requireAdmin(db), async (req: AuthedRequest, res, next) => {
    try {
      const keys = await db.adminMcpKey.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, scopes: true, createdAt: true, lastUsedAt: true, revokedAt: true } });
      res.json({ ok: true, keys });
    } catch (error) { next(error); }
  });
  router.post("/admin/mcp-keys", requireAuth, requireAdmin(db), requireRecentReauthentication(), async (req: AuthedRequest, res, next) => {
    try {
      const input = z.object({ name: z.string().trim().min(2).max(80), scopes: z.array(z.enum(SCOPES)).min(1).max(SCOPES.length) }).parse(req.body);
      const active = await db.adminMcpKey.count({ where: { userId: req.user!.id, revokedAt: null } });
      if (active >= 5) return next(badRequest("You can keep at most five active administrator MCP keys."));
      const raw = PREFIX + randomBytes(32).toString("base64url");
      const key = await db.adminMcpKey.create({ data: { userId: req.user!.id, name: input.name, keyHash: sha(raw), scopes: [...new Set(input.scopes)] }, select: { id: true, name: true, scopes: true, createdAt: true } });
      res.status(201).json({ ok: true, key: { ...key, secret: raw } });
    } catch (error) { next(error); }
  });
  router.post("/admin/mcp-keys/:id/revoke", requireAuth, requireAdmin(db), async (req: AuthedRequest, res, next) => {
    try {
      const result = await db.adminMcpKey.updateMany({ where: { id: req.params.id, userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (!result.count) return next(notFound("Active MCP key not found."));
      res.json({ ok: true, revoked: true });
    } catch (error) { next(error); }
  });

  router.post("/mcp/admin", parser, authAdminKey.bind(null, db), async (req: Request & { adminMcpKey?: KeyContext }, res) => {
    const body = req.body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
    const id = body?.id;
    if (body?.jsonrpc !== "2.0" || typeof body.method !== "string") return res.status(400).json(rpcError(id, -32600, "Invalid JSON-RPC request."));
    if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") return res.status(202).end();
    if (body.method === "initialize") return res.json({ jsonrpc: "2.0", id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "arctester-admin-mcp", version: "1.0.0" } } });
    if (body.method === "ping") return res.json({ jsonrpc: "2.0", id, result: {} });
    const key = req.adminMcpKey!;
    if (body.method === "tools/list") {
      return res.json({ jsonrpc: "2.0", id, result: { tools: [
        { name: "list_students", description: "Search and page through student accounts for administration. Returns student profile identifiers and access status; requires students:read.", inputSchema: { type: "object", properties: { search: { type: "string", maxLength: 120 }, accessStatus: { type: "string", enum: ["PENDING","APPROVED","REJECTED"] }, page: { type: "integer", minimum: 1, maximum: 100000 }, limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "get_student_performance_for_review", description: "Retrieve privacy-conscious practice and graded exam aggregates for an approved student so the assistant can compose an evidence-based performance review. Requires students:review.", inputSchema: { type: "object", required: ["studentId"], properties: { studentId: { type: "integer", minimum: 1 }, modelId: { type: "string", pattern: "^[a-z][a-z0-9_-]{1,63}$", description: "Optional active Model Lab model ID; defaults to student_readiness." } } } },
        { name: "send_student_performance_review", description: "Send the assistant-written performance review to the student as an in-app notification. Requires confirm=true and students:review.", inputSchema: { type: "object", required: ["studentId","title","message","confirm"], properties: { studentId: { type: "integer", minimum: 1 }, title: { type: "string", minLength: 3, maxLength: 120 }, message: { type: "string", minLength: 20, maxLength: 3000 }, confirm: { type: "boolean" } } } },
        { name: "set_student_access_status", description: "Approve, reject, or return a student account to pending. Requires confirm=true; status changes invalidate existing sessions.", inputSchema: { type: "object", required: ["studentId","accessStatus","confirm"], properties: { studentId: { type: "integer", minimum: 1 }, accessStatus: { type: "string", enum: ["PENDING","APPROVED","REJECTED"] }, confirm: { type: "boolean" } } } },
        { name: "update_student_profile", description: "Update validated student profile fields. Requires confirm=true and students:manage scope.", inputSchema: { type: "object", required: ["studentId","patch","confirm"], properties: { studentId: { type: "integer", minimum: 1 }, patch: { type: "object", properties: { fullName: { type: "string", minLength: 2, maxLength: 100 }, email: { type: "string", format: "email", maxLength: 254 }, collegeName: { type: "string", maxLength: 180 }, collegeCode: { type: "string", maxLength: 20 }, postalPin: { type: "string", maxLength: 20 }, branchName: { type: "string", maxLength: 120 }, branchCode: { type: "string", maxLength: 20 }, registrationNumber: { type: ["string","null"], maxLength: 12 } } }, confirm: { type: "boolean" } } } },
        { name: "remove_student_account", description: "Anonymize and revoke a student account while retaining linked academic records. Destructive; requires confirm=true and students:manage.", inputSchema: { type: "object", required: ["studentId","confirm"], properties: { studentId: { type: "integer", minimum: 1 }, confirm: { type: "boolean" } } } },
        { name: "search_question_bank", description: "Search official ArcTester question bank by subject/topic/review status and branch audience. Returns audienceScope and target branch metadata. Use reviewStatus=DELETED to inspect Trash; omitted status excludes Trash.", inputSchema: { type: "object", properties: { search: { type: "string" }, subject: { type: "string" }, topic: { type: "string" }, reviewStatus: { type: "string", enum: ["DRAFT","APPROVED","REJECTED","DELETED"] }, audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"] }, targetBranchCode: { type: "string" }, targetBranchName: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "create_questions", description: "Create up to 100 official question drafts. Each question may include audienceScope, targetBranchCode and targetBranchName. Optional audience defaults apply to questions that omit audience fields. Use ALL for common MPC questions and BRANCH for branch-only questions. Drafts are not automatically approved.", inputSchema: { type: "object", required: ["questions"], properties: { questions: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", properties: { subject: { type: "string" }, topic: { type: "string" }, text: { type: "string" }, options: { type: "array", items: { type: "string" } }, correctIndex: { type: "integer" }, explanation: { type: "string" }, source: { type: "string" }, difficulty: { type: "string", enum: ["easy","medium","hard"] }, questionType: { type: "string", enum: ["mcq","multi_select","true_false","fill_blank","numeric","matching"] }, promptData: { type: "object", additionalProperties: true }, answerData: { type: "object", additionalProperties: true }, audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"], description: "ALL for common subjects; BRANCH for branch-specific questions." }, targetCollegeCode: { type: "string" }, targetCollegeName: { type: "string" }, targetBranchCode: { type: "string", description: "Branch code such as MEC or CSE." }, targetBranchName: { type: "string", description: "Branch name for the question audience." }, targetStudentIds: { type: "array", items: { type: "integer", minimum: 1 } } } } }, audience: { type: "object", properties: { audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"], description: "Set BRANCH for branch-specific content; ALL is shared across branches, including MPC." }, targetCollegeCode: { type: "string" }, targetCollegeName: { type: "string" }, targetBranchCode: { type: "string", description: "Branch code, e.g. CSE or MEC." }, targetBranchName: { type: "string", description: "Branch name, e.g. Computer Engineering or Mechanical Engineering." }, targetStudentIds: { type: "array", items: { type: "integer", minimum: 1 } } } } } } },
        { name: "import_questions", description: "Bulk-import a CSV or JSON question file as official drafts. Use audience defaults to tag the whole upload to a branch (BRANCH + targetBranchCode/name), a college, or ALL for shared MPC. Per-row audience fields in the file override defaults. Up to 2,000 questions; never auto-approves.", inputSchema: { type: "object", required: ["format","content"], properties: { format: { type: "string", enum: ["csv","json"] }, content: { type: "string", description: "Raw CSV text or JSON array of question objects/tuples." }, audience: { type: "object", properties: { audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"], description: "Set BRANCH for branch-specific content; ALL is shared across branches, including MPC." }, targetCollegeCode: { type: "string" }, targetCollegeName: { type: "string" }, targetBranchCode: { type: "string", description: "Branch code, e.g. CSE or MEC." }, targetBranchName: { type: "string", description: "Branch name, e.g. Computer Engineering or Mechanical Engineering." }, targetStudentIds: { type: "array", items: { type: "integer", minimum: 1 } } } } } } },
        { name: "approve_questions", description: "Approve selected draft questions only after explicit confirm=true. Requires source information.", inputSchema: { type: "object", required: ["ids","confirm"], properties: { ids: { type: "array", minItems: 1, maxItems: 200 }, confirm: { type: "boolean" } } } },
        { name: "edit_question", description: "Edit one official question by ID, including approved questions. Preserves its review status unless you separately change review status; requires questions:review.", inputSchema: { type: "object", required: ["id","patch"], properties: { id: { type: "integer" }, patch: { type: "object" } } } },
        { name: "delete_questions", description: "Move questions to Trash (soft delete), retaining IDs, exam snapshots and answers. Requires confirm=true and questions:review.", inputSchema: { type: "object", required: ["ids","confirm"], properties: { ids: { type: "array", minItems: 1, maxItems: 200, items: { type: "integer", minimum: 1 } }, confirm: { type: "boolean" } } } },
        { name: "restore_questions", description: "Restore questions from Trash to DRAFT, APPROVED or REJECTED. APPROVED requires a real source. Requires confirm=true and questions:review.", inputSchema: { type: "object", required: ["ids","reviewStatus","confirm"], properties: { ids: { type: "array", minItems: 1, maxItems: 200, items: { type: "integer", minimum: 1 } }, reviewStatus: { type: "string", enum: ["DRAFT","APPROVED","REJECTED"] }, confirm: { type: "boolean" } } } },
        { name: "permanently_delete_questions", description: "Permanently remove questions already in Trash only when no attempts, exam snapshots, statistics, lesson links, path answers or reviews reference them. Irreversible; requires confirm=true and questions:review.", inputSchema: { type: "object", required: ["ids","confirm"], properties: { ids: { type: "array", minItems: 1, maxItems: 200, items: { type: "integer", minimum: 1 } }, confirm: { type: "boolean" } } } },
        { name: "reject_questions", description: "Reject selected draft questions only after explicit confirm=true.", inputSchema: { type: "object", required: ["ids","confirm"], properties: { ids: { type: "array", minItems: 1, maxItems: 200 }, confirm: { type: "boolean" } } } },
        { name: "create_question_paper", description: "Create an unpublished exam draft from approved official questions. No students are assigned.", inputSchema: { type: "object", required: ["title","questionIds","durationMinutes"], properties: { title: { type: "string" }, description: { type: "string" }, instructions: { type: "string" }, questionIds: { type: "array", minItems: 1, maxItems: 200 }, durationMinutes: { type: "integer", minimum: 1, maximum: 600 }, marks: { type: "number" }, negativeMarks: { type: "number" } } } },
        { name: "publish_question_paper", description: "Publish a saved exam draft only after explicit confirm=true. This makes the exam eligible for assignment.", inputSchema: { type: "object", required: ["examId","confirm"], properties: { examId: { type: "string" }, confirm: { type: "boolean" } } } },
        { name: "assign_question_paper", description: "Assign a published exam to approved student IDs only after explicit confirm=true. Existing assignments are skipped.", inputSchema: { type: "object", required: ["examId","studentIds","confirm"], properties: { examId: { type: "string" }, studentIds: { type: "array", minItems: 1, maxItems: 1000 }, availableFrom: { type: "string" }, dueAt: { type: "string" }, confirm: { type: "boolean" } } } },
        { name: "list_exam_results", description: "Read recent official exam submission summaries.", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "create_announcement", description: "Create an administrator announcement for students.", inputSchema: { type: "object", required: ["title","message"], properties: { title: { type: "string" }, message: { type: "string" }, expiresAt: { type: "string" } } } },
        { name: "read_mcp_audit", description: "Read recent tool names and sanitized audit summaries. Secrets and request bodies are never included.", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "list_registered_models", description: "List registered model versions and active assignment by modelId. Does not run inference.", inputSchema: { type: "object", properties: { modelId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "read_model_drift", description: "Read privacy-preserving hourly feature-bucket counters for model inference. Values are coarse or hashed; raw feature values are not stored.", inputSchema: { type: "object", properties: { modelId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 500 } } } },
        { name: "queue_model_retraining", description: "Queue a new training job using the active model's original training dataset. Requires explicit confirmation and a running worker; does not train inline or activate the new candidate.", inputSchema: { type: "object", required: ["modelId","confirm"], properties: { modelId: { type: "string" }, seed: { type: "integer", minimum: 0, maximum: 1000000 }, epochs: { type: "integer", minimum: 1, maximum: 200 }, batchSize: { type: "integer", minimum: 1, maximum: 512 }, confirm: { type: "boolean" } } } },
        { name: "create_model_dataset", description: "Create a fingerprinted, provenance-labelled dataset from supplied rows. Never import raw student records; provide de-identified or synthetic samples.", inputSchema: { type: "object", required: ["name","task","targetColumn","targetType","featureSchema","samples","sourceDescription","datasetKind"], properties: { name: { type: "string" }, task: { type: "string", enum: ["classification","regression"] }, targetColumn: { type: "string" }, targetType: { type: "string", enum: ["string","number"] }, featureSchema: { type: "array", items: { type: "object", required: ["name","type"], properties: { name: { type: "string" }, type: { type: "string", enum: ["string","number","boolean"] } } } }, samples: { type: "array", minItems: 1, maxItems: 500, items: { type: "object" } }, sourceDescription: { type: "string" }, sourceAttested: { type: "boolean" }, confirmSourceAttestation: { type: "boolean" }, datasetKind: { type: "string", enum: ["training","validation","verification","synthetic"] } } } },
        { name: "get_model_verification_data", description: "Read a page of rows from an attested verification dataset for offline evaluation.", inputSchema: { type: "object", required: ["datasetId"], properties: { datasetId: { type: "string" }, offset: { type: "integer", minimum: 0, maximum: 10000 }, limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "queue_model_training", description: "Queue a training job. It remains QUEUED until a configured worker claims and completes it; this tool does not train inline.", inputSchema: { type: "object", required: ["datasetId","modelId","confirm"], properties: { datasetId: { type: "string" }, modelId: { type: "string" }, seed: { type: "integer", minimum: 0, maximum: 1000000 }, epochs: { type: "integer", minimum: 1, maximum: 200 }, batchSize: { type: "integer", minimum: 1, maximum: 512 }, confirm: { type: "boolean" } } } },
        { name: "list_model_training_jobs", description: "Read recent model training jobs and worker status.", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "register_model_version", description: "Register a candidate artifact URI and SHA-256 for a model version. Registration does not activate it.", inputSchema: { type: "object", required: ["modelId","version","algorithm","task","datasetId","artifactUri","sha256","confirm"], properties: { modelId: { type: "string" }, version: { type: "integer", minimum: 1 }, algorithm: { type: "string", enum: ["random_forest","gradient_boosting","logistic_regression","linear_regression","xgboost","pytorch","custom"] }, task: { type: "string", enum: ["classification","regression"] }, datasetId: { type: "string" }, artifactUri: { type: "string" }, sha256: { type: "string" }, framework: { type: "string" }, inputSchema: { type: "object" }, outputSchema: { type: "object" }, confirm: { type: "boolean" } } } },
        { name: "record_model_evaluation", description: "Record an admin-attested candidate-vs-baseline result on an attested verification dataset. Candidate must not regress on the primary metric.", inputSchema: { type: "object", required: ["modelId","candidateVersion","baselineVersion","datasetId","sampleCount","metrics","confirm"], properties: { modelId: { type: "string" }, candidateVersion: { type: "integer", minimum: 1 }, baselineVersion: { type: "integer", minimum: 1 }, datasetId: { type: "string" }, sampleCount: { type: "integer", minimum: 1 }, metrics: { type: "object" }, confirm: { type: "boolean" } } } },
        { name: "evaluate_registered_model", description: "Compute candidate and baseline predictions from registered native artifacts on an attested verification dataset. Records real accuracy or MAE; does not train or activate.", inputSchema: { type: "object", required: ["modelId","candidateVersion","baselineVersion","datasetId","confirm"], properties: { modelId: { type: "string" }, candidateVersion: { type: "integer", minimum: 1 }, baselineVersion: { type: "integer", minimum: 1 }, datasetId: { type: "string" }, confirm: { type: "boolean" } } } },
        { name: "activate_model_version", description: "Assign a registered version as active for its modelId only after a passing verification evaluation and explicit confirmation. This updates registry assignment; inference consumers must separately support the modelId.", inputSchema: { type: "object", required: ["modelId","version","confirm"], properties: { modelId: { type: "string" }, version: { type: "integer", minimum: 1 }, confirm: { type: "boolean" } } } },
        { name: "get_question_details", description: "Fetch full authoring and answer-key details for specific question IDs, including source, explanation, type-specific data, review state and audience. Requires questions:read.", inputSchema: { type: "object", required: ["ids"], properties: { ids: { type: "array", minItems: 1, maxItems: 100, items: { type: "integer", minimum: 1 } } } } },
        { name: "analyze_question_bank_quality", description: "Audit question-bank quality by subject/topic/status/branch: missing sources or explanations, suspiciously short prompts, normalized duplicate text, difficulty/type distributions and a bounded issue list. Requires questions:read.", inputSchema: { type: "object", properties: { subject: { type: "string", maxLength: 100 }, topic: { type: "string", maxLength: 100 }, reviewStatus: { type: "string", enum: ["DRAFT","APPROVED","REJECTED"] }, targetBranchCode: { type: "string", maxLength: 40 }, limit: { type: "integer", minimum: 1, maximum: 2000 } } } },
        { name: "get_question_paper_details", description: "Read the exact saved exam version including immutable question snapshots, answer keys, marks, publication state and assignment/submission status counts. Requires papers:read.", inputSchema: { type: "object", required: ["examId"], properties: { examId: { type: "string", minLength: 1 }, version: { type: "integer", minimum: 1 } } } },
        { name: "analyze_question_paper", description: "Run a paper-level quality audit: total marks, per-subject/topic balance, duplicated prompts, missing answer/explanation, zero or invalid marks, duration estimate and assignment status. Does not modify the paper. Requires papers:read.", inputSchema: { type: "object", required: ["examId"], properties: { examId: { type: "string", minLength: 1 }, version: { type: "integer", minimum: 1 } } } },
        { name: "inspect_exam_assignments", description: "Inspect every published version of an exam and the student assignment, session, and submission status. Use this to diagnose an exam a student says is missing. Requires papers:read.", inputSchema: { type: "object", required: ["examId"], properties: { examId: { type: "string", minLength: 1 }, studentId: { type: "integer", minimum: 1 } } } },

        { name: "list_lesson_drafts", description: "List recent ArcTester lesson drafts and publication states. Requires lessons:read.", inputSchema: { type: "object", properties: { status: { type: "string", enum: ["DRAFT","PUBLISHED"] }, subject: { type: "string", maxLength: 100 }, limit: { type: "integer", minimum: 1, maximum: 100 } } } },
        { name: "get_lesson_draft", description: "Read a lesson draft including its validated script and storyboard JSON. Timeline actions are declarative animation instructions, not executable code. Requires lessons:read.", inputSchema: { type: "object", required: ["lessonId"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 } } } },
        { name: "create_lesson_draft", description: "Create an unpublished lesson from supplied JSON. The storyboard may include declarative scene timelines and animation actions. Content remains DRAFT and requires human review before publishing. Requires lessons:write.", inputSchema: { type: "object", required: ["title","subject","topic","script","storyboard"], properties: { title: { type: "string", minLength: 3, maxLength: 160 }, subject: { type: "string", minLength: 2, maxLength: 100 }, topic: { type: "string", minLength: 2, maxLength: 160 }, script: { type: "object" }, storyboard: { type: "object" }, audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"] }, targetCollegeCode: { type: "string", maxLength: 40 }, targetCollegeName: { type: "string", maxLength: 160 }, targetBranchCode: { type: "string", maxLength: 40 }, targetBranchName: { type: "string", maxLength: 160 }, targetStudentIds: { type: "array", maxItems: 500, items: { type: "integer", minimum: 1 } } } } },
        { name: "update_lesson_draft", description: "Update an unpublished lesson draft with a complete validated script and storyboard. Requires expectedUpdatedAt from get_lesson_draft to prevent overwriting newer edits. Requires lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","title","script","storyboard"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, title: { type: "string", minLength: 3, maxLength: 160 }, script: { type: "object" }, storyboard: { type: "object" }, audienceScope: { type: "string", enum: ["ALL","COLLEGE","BRANCH","STUDENTS"] }, targetCollegeCode: { type: "string", maxLength: 40 }, targetCollegeName: { type: "string", maxLength: 160 }, targetBranchCode: { type: "string", maxLength: 40 }, targetBranchName: { type: "string", maxLength: 160 }, targetStudentIds: { type: "array", maxItems: 500, items: { type: "integer", minimum: 1 } } } } },
        { name: "add_lesson_animation_actions", description: "Append 1-48 declarative animation actions to one scene in a single atomic update. The entire resulting timeline is validated before saving. Requires expectedUpdatedAt and animations:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex","actions"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, actions: { type: "array", minItems: 1, maxItems: 48, items: { type: "object" } } } } },
        { name: "set_lesson_animation_track", description: "Create or replace one property-specific keyframe track for a diagram item. Supports x, y, scale, rotationDeg and opacity; compiles to the existing deterministic timeline format and preserves other property tracks. Requires expectedUpdatedAt and animations:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex","targetIndex","property","keyframes"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, targetIndex: { type: "integer", minimum: 0, maximum: 11 }, property: { type: "string", enum: ["x","y","scale","rotationDeg","opacity"] }, keyframes: { type: "array", minItems: 1, maxItems: 24, items: { type: "object", required: ["atMs","value"], properties: { atMs: { type: "integer", minimum: 0, maximum: 45000 }, value: { type: "number" }, durationMs: { type: "integer", minimum: 100, maximum: 10000 }, easing: { type: "string", enum: ["linear","ease_in","ease_out","ease_in_out"] } } } } } } },
        { name: "replace_lesson_scene_timeline", description: "Replace every animation action in a scene with a complete validated timeline. Useful for retiming or rebuilding an animation. Requires expectedUpdatedAt and animations:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex","timeline"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, timeline: { type: "array", maxItems: 48, items: { type: "object" } } } } },
        { name: "duplicate_lesson_scene", description: "Duplicate an existing scene and insert the copy at a chosen position in an unpublished lesson. Validates the complete storyboard and uses optimistic concurrency. Requires lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, insertAt: { type: "integer", minimum: 0, maximum: 24 } } } },
        { name: "get_lesson_scene_templates", description: "Return reusable, schema-compatible scene patterns for title cards, progressive diagrams, step sequences, worked equations and interactive checkpoints. Requires lessons:read.", inputSchema: { type: "object", properties: {} } },
        { name: "apply_lesson_scene_template", description: "Instantiate a reusable scene template, apply validated content overrides, and insert it into an unpublished lesson draft. Defaults to immediately before the final checkpoint. Requires expectedUpdatedAt and lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","templateId"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, templateId: { type: "string", enum: ["progressive_diagram","step_by_step","worked_equation","interactive_checkpoint","concept_reveal"] }, position: { type: "integer", minimum: 0, maximum: 23 }, overrides: { type: "object" } } } },
        { name: "add_lesson_animation_action", description: "Append one schema-validated declarative animation timeline action to a diagram/step scene in an unpublished lesson draft. Supported actions: reveal_item, highlight_item, reveal_step, emphasize_text, move_item, scale_item, rotate_item, fade_item. Requires expectedUpdatedAt and animations:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex","action"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, action: { type: "object", required: ["atMs","action"], properties: { atMs: { type: "integer", minimum: 0, maximum: 45000 }, action: { type: "string", enum: ["reveal_item","highlight_item","reveal_step","emphasize_text","move_item","scale_item","rotate_item","fade_item"] }, targetIndex: { type: "integer", minimum: 0, maximum: 11 }, durationMs: { type: "integer", minimum: 100, maximum: 10000 }, easing: { type: "string", enum: ["linear","ease_in","ease_out","ease_in_out"] }, x: { type: "number", minimum: -500, maximum: 500 }, y: { type: "number", minimum: -500, maximum: 500 }, scale: { type: "number", minimum: 0.1, maximum: 4 }, rotationDeg: { type: "number", minimum: -360, maximum: 360 }, opacity: { type: "number", minimum: 0, maximum: 1 } } } } } },
        { name: "add_lesson_scene", description: "Insert a complete schema-validated scene into an unpublished lesson draft at a chosen position. Requires expectedUpdatedAt from get_lesson_draft and lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","scene"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, position: { type: "integer", minimum: 0, maximum: 24 }, scene: { type: "object" } } } },
        { name: "update_lesson_scene", description: "Replace one scene in an unpublished lesson draft with a complete validated scene. Preserves other scenes and requires optimistic concurrency. Requires lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneIndex","scene"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneIndex: { type: "integer", minimum: 0, maximum: 23 }, scene: { type: "object" } } } },
        { name: "reorder_lesson_scenes", description: "Reorder all scenes using a complete permutation of their current zero-based indexes. No scene is added or removed. Requires expectedUpdatedAt and lessons:write.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","sceneOrder"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, sceneOrder: { type: "array", minItems: 3, maxItems: 24, items: { type: "integer", minimum: 0, maximum: 23 } } } } },
        { name: "analyze_lesson_quality", description: "Run a deterministic authoring QA audit for instructional completeness, visual variety, narration, examples, checkpoints, source grounding and timeline cues. Returns actionable warnings; it does not modify or approve content. Requires lessons:read.", inputSchema: { type: "object", required: ["script","storyboard"], properties: { script: { type: "object" }, storyboard: { type: "object" } } } },
        { name: "get_lesson_authoring_guide", description: "Return the canonical ArcTester authoring playbook for AI lesson builders: scene patterns, narration standards, animation cues, checkpoint rules, accessibility and review requirements. Requires lessons:read.", inputSchema: { type: "object", properties: {} } },
        { name: "validate_lesson_draft", description: "Run the canonical server-side lesson validator on either a saved lessonId or a supplied script and storyboard. Does not save, approve or publish. Requires lessons:read.", inputSchema: { type: "object", properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, script: { type: "object" }, storyboard: { type: "object" } }, oneOf: [{ required: ["lessonId"] }, { required: ["script","storyboard"] }] } },
        { name: "publish_lesson_draft", description: "Publish a lesson draft only after human review. Fetch the draft first, review factual accuracy, syllabus fit, sources, answer keys, language, accessibility and asset licenses, then call with its exact updatedAt and confirm=true. Requires lessons:publish.", inputSchema: { type: "object", required: ["lessonId","expectedUpdatedAt","confirm"], properties: { lessonId: { type: "string", minLength: 1, maxLength: 64 }, expectedUpdatedAt: { type: "string", format: "date-time" }, confirm: { type: "boolean", const: true } } } },
        { name: "get_admin_system_health", description: "Read privacy-safe operational counts for students, question review, exams, assignments, sessions and submissions. Does not expose secrets or raw student answers. Requires activity:read.", inputSchema: { type: "object", properties: {} } },
      ] } });
    }
    if (body.method !== "tools/call") return res.json(rpcError(id, -32601, "Method not found."));
    const params = body.params as { name?: unknown; arguments?: unknown };
    if (typeof params?.name !== "string") return res.json(rpcError(id, -32602, "Tool name is required."));
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
    let success = false, summary = "";
    try {
      let output: unknown;
      switch (params.name) {

        case "list_lesson_drafts": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          const input = z.object({ status: z.enum(["DRAFT","PUBLISHED"]).optional(), subject: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(100).default(30) }).parse(args);
          const drafts = await db.lessonDraft.findMany({
            where: { ...(input.status ? { status: input.status } : {}), ...(input.subject ? { subject: { contains: input.subject, mode: "insensitive" as const } } : {}) },
            orderBy: { updatedAt: "desc" }, take: input.limit,
            select: { id: true, title: true, subject: true, topic: true, status: true, audienceScope: true, provider: true, model: true, createdAt: true, updatedAt: true },
          });
          output = { drafts }; summary = "listed " + drafts.length + " lesson drafts"; break;
        }
        case "get_lesson_draft": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64) }).parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          output = { draft: { id: draft.id, title: draft.title, subject: draft.subject, topic: draft.topic, status: draft.status, audienceScope: draft.audienceScope, targetCollegeCode: draft.targetCollegeCode, targetCollegeName: draft.targetCollegeName, targetBranchCode: draft.targetBranchCode, targetBranchName: draft.targetBranchName, targetStudentIds: JSON.parse(draft.targetStudentIdsJson), script: JSON.parse(draft.scriptJson), storyboard: JSON.parse(draft.storyboardJson), createdAt: draft.createdAt, updatedAt: draft.updatedAt } };
          summary = "read lesson draft " + draft.id; break;
        }
        case "create_lesson_draft": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({
            title: z.string().trim().min(3).max(160), subject: z.string().trim().min(2).max(100), topic: z.string().trim().min(2).max(160),
            script: z.unknown(), storyboard: z.unknown(),
            audienceScope: z.enum(["ALL","COLLEGE","BRANCH","STUDENTS"]).default("ALL"),
            targetStudentIds: z.array(z.number().int().positive()).max(500).default([]),
            targetCollegeCode: z.string().trim().max(40).default(""), targetCollegeName: z.string().trim().max(160).default(""),
            targetBranchCode: z.string().trim().max(40).default(""), targetBranchName: z.string().trim().max(160).default(""),
          }).strict().superRefine((value, ctx) => {
            if (value.title !== (value.script as { title?: unknown } | null)?.title) ctx.addIssue({ code: "custom", message: "Lesson title must match script.title.", path: ["title"] });
            if (value.audienceScope === "COLLEGE" && !value.targetCollegeCode && !value.targetCollegeName) ctx.addIssue({ code: "custom", message: "College audience requires a college code or name.", path: ["targetCollegeName"] });
            if (value.audienceScope === "BRANCH" && !value.targetBranchCode && !value.targetBranchName) ctx.addIssue({ code: "custom", message: "Branch audience requires a branch code or name.", path: ["targetBranchName"] });
            if (value.audienceScope === "STUDENTS" && value.targetStudentIds.length === 0) ctx.addIssue({ code: "custom", message: "Student audience requires at least one student ID.", path: ["targetStudentIds"] });
          }).parse(args);
          const script = LessonScriptSchema.parse(input.script);
          const storyboard = LessonStoryboardSchema.parse(input.storyboard);
          const draft = await db.lessonDraft.create({ data: {
            createdById: key.userId, title: input.title, subject: input.subject, topic: input.topic,
            sourceTitle: "Created through administrator MCP", sourceText: "Structured lesson content supplied through Admin MCP; human review required.",
            scriptJson: JSON.stringify(script), storyboardJson: JSON.stringify(storyboard),
            audienceScope: input.audienceScope, targetCollegeCode: input.targetCollegeCode || null, targetCollegeName: input.targetCollegeName || null,
            targetBranchCode: input.targetBranchCode || null, targetBranchName: input.targetBranchName || null,
            targetStudentIdsJson: JSON.stringify(input.targetStudentIds), provider: "admin-mcp", model: "structured-json-v1", status: "DRAFT",
          }, select: { id: true, title: true, subject: true, topic: true, status: true, audienceScope: true, createdAt: true, updatedAt: true } });
          output = { draft, reviewRequired: true }; summary = "created lesson draft " + draft.id; break;
        }
        case "update_lesson_draft": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({
            lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(),
            title: z.string().trim().min(3).max(160), script: z.unknown(), storyboard: z.unknown(),
            audienceScope: z.enum(["ALL","COLLEGE","BRANCH","STUDENTS"]).optional(),
            targetStudentIds: z.array(z.number().int().positive()).max(500).optional(),
            targetCollegeCode: z.string().trim().max(40).optional(), targetCollegeName: z.string().trim().max(160).optional(),
            targetBranchCode: z.string().trim().max(40).optional(), targetBranchName: z.string().trim().max(160).optional(),
          }).strict().parse(args);
          const script = LessonScriptSchema.parse(input.script), storyboard = LessonStoryboardSchema.parse(input.storyboard);
          if (script.title !== input.title) return res.json(rpcError(id, -32602, "Lesson title must match script.title."));
          const existing = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true } });
          if (!existing) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (existing.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable. Create a new draft/version before editing."));
          if (existing.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before updating."));
          const updated = await db.lessonDraft.updateMany({
            where: { id: input.lessonId, status: "DRAFT", updatedAt: existing.updatedAt },
            data: {
              title: input.title, scriptJson: JSON.stringify(script), storyboardJson: JSON.stringify(storyboard),
              ...(input.audienceScope !== undefined ? { audienceScope: input.audienceScope } : {}),
              ...(input.targetStudentIds !== undefined ? { targetStudentIdsJson: JSON.stringify(input.targetStudentIds) } : {}),
              ...(input.targetCollegeCode !== undefined ? { targetCollegeCode: input.targetCollegeCode || null } : {}),
              ...(input.targetCollegeName !== undefined ? { targetCollegeName: input.targetCollegeName || null } : {}),
              ...(input.targetBranchCode !== undefined ? { targetBranchCode: input.targetBranchCode || null } : {}),
              ...(input.targetBranchName !== undefined ? { targetBranchName: input.targetBranchName || null } : {}),
            },
          });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during update. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, title: true, status: true, updatedAt: true } });
          output = { draft: saved }; summary = "updated lesson draft " + input.lessonId; break;
        }
        case "add_lesson_animation_actions": {
          if (!scope(key, "animations:write")) return res.json(rpcError(id, -32003, "Missing animations:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneIndex: z.number().int().min(0).max(23), actions: z.array(z.unknown()).min(1).max(48) }).strict().parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before adding animation."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const scene = storyboard.scenes[input.sceneIndex];
          if (!scene) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          const validatedScene = LessonSceneSchema.parse({ ...scene, timeline: [...scene.timeline, ...input.actions] });
          storyboard.scenes[input.sceneIndex] = validatedScene;
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during batch animation update. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, sceneIndex: input.sceneIndex, addedActionCount: input.actions.length, timelineActionCount: normalized.scenes[input.sceneIndex].timeline.length, updatedAt: saved?.updatedAt };
          summary = "added " + input.actions.length + " animation actions to lesson " + input.lessonId + " scene " + input.sceneIndex; break;
        }
        case "set_lesson_animation_track": {
          if (!scope(key, "animations:write")) return res.json(rpcError(id, -32003, "Missing animations:write scope."));
          const input = z.object({
            lessonId: z.string().trim().min(1).max(64),
            expectedUpdatedAt: z.string().datetime(),
            sceneIndex: z.number().int().min(0).max(23),
            targetIndex: z.number().int().min(0).max(11),
            property: z.enum(["x","y","scale","rotationDeg","opacity"]),
            keyframes: z.array(z.object({
              atMs: z.number().int().min(0).max(45000),
              value: z.number(),
              durationMs: z.number().int().min(100).max(10000).default(600),
              easing: z.enum(["linear","ease_in","ease_out","ease_in_out"]).default("linear"),
            }).strict()).min(1).max(24),
          }).strict().superRefine((value, ctx) => {
            for (let index = 1; index < value.keyframes.length; index += 1) {
              if (value.keyframes[index].atMs <= value.keyframes[index - 1].atMs) {
                ctx.addIssue({ code: "custom", message: "Keyframes must be ordered by strictly increasing atMs values.", path: ["keyframes", index, "atMs"] });
              }
            }
            value.keyframes.forEach((frame, index) => {
              const valid = value.property === "scale" ? frame.value >= 0.1 && frame.value <= 4
                : value.property === "rotationDeg" ? frame.value >= -360 && frame.value <= 360
                : value.property === "opacity" ? frame.value >= 0 && frame.value <= 1
                : frame.value >= -500 && frame.value <= 500;
              if (!valid) ctx.addIssue({ code: "custom", message: "Keyframe value is outside the supported range for " + value.property + ".", path: ["keyframes", index, "value"] });
            });
          }).parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before setting an animation track."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const scene = storyboard.scenes[input.sceneIndex];
          if (!scene) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          if (scene.sceneType !== "diagram" || input.targetIndex >= scene.visual.items.length) return res.json(rpcError(id, -32602, "Animation tracks require an existing diagram item target."));
          if (input.keyframes.some((frame) => frame.atMs >= scene.durationMs)) return res.json(rpcError(id, -32602, "Every keyframe must start before the scene ends."));
          const actionName = input.property === "x" || input.property === "y" ? "move_item"
            : input.property === "scale" ? "scale_item"
            : input.property === "rotationDeg" ? "rotate_item" : "fade_item";
          const timeline = scene.timeline.flatMap((action) => {
            if (action.targetIndex !== input.targetIndex || action.action !== actionName || typeof action[input.property] !== "number") return [action];
            const remaining = { ...action };
            delete remaining[input.property];
            if (actionName === "move_item" && (typeof remaining.x === "number" || typeof remaining.y === "number")) return [remaining];
            return [];
          });
          const compiled = input.keyframes.map((frame) => ({
            atMs: frame.atMs, action: actionName, targetIndex: input.targetIndex,
            durationMs: frame.durationMs, easing: frame.easing, [input.property]: frame.value,
          }));
          const validatedScene = LessonSceneSchema.parse({ ...scene, timeline: [...timeline, ...compiled].sort((left, right) => left.atMs - right.atMs) });
          storyboard.scenes[input.sceneIndex] = validatedScene;
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({
            where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt },
            data: { storyboardJson: JSON.stringify(normalized) },
          });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during animation track update. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, sceneIndex: input.sceneIndex, targetIndex: input.targetIndex, property: input.property, keyframeCount: input.keyframes.length, timelineActionCount: normalized.scenes[input.sceneIndex].timeline.length, updatedAt: saved?.updatedAt };
          summary = "set " + input.property + " animation track for lesson " + input.lessonId + " scene " + input.sceneIndex; break;
        }
        case "replace_lesson_scene_timeline": {
          if (!scope(key, "animations:write")) return res.json(rpcError(id, -32003, "Missing animations:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneIndex: z.number().int().min(0).max(23), timeline: z.array(z.unknown()).max(48) }).strict().parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before replacing the timeline."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const scene = storyboard.scenes[input.sceneIndex];
          if (!scene) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          storyboard.scenes[input.sceneIndex] = LessonSceneSchema.parse({ ...scene, timeline: input.timeline });
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during timeline replacement. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, sceneIndex: input.sceneIndex, timelineActionCount: normalized.scenes[input.sceneIndex].timeline.length, updatedAt: saved?.updatedAt };
          summary = "replaced animation timeline for lesson " + input.lessonId + " scene " + input.sceneIndex; break;
        }
        case "duplicate_lesson_scene": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneIndex: z.number().int().min(0).max(23), insertAt: z.number().int().min(0).max(24).optional() }).strict().parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before duplicating a scene."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const scene = storyboard.scenes[input.sceneIndex];
          if (!scene) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          const insertAt = input.insertAt ?? input.sceneIndex + 1;
          if (insertAt > storyboard.scenes.length) return res.json(rpcError(id, -32602, "Scene insertion position cannot skip beyond the current scene list."));
          storyboard.scenes.splice(insertAt, 0, JSON.parse(JSON.stringify(scene)) as typeof scene);
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during scene duplication. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, duplicatedSceneIndex: input.sceneIndex, insertedAt: insertAt, sceneCount: normalized.scenes.length, updatedAt: saved?.updatedAt };
          summary = "duplicated scene in lesson " + input.lessonId; break;
        }
        case "get_lesson_scene_templates": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          output = {
            templates: LESSON_SCENE_TEMPLATES,
            note: "Templates are starting patterns, not approved content. Replace placeholder text and validate every completed scene against the current lesson schema."
          };
          summary = "returned reusable lesson scene templates"; break;
        }
        case "apply_lesson_scene_template": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({
            lessonId: z.string().trim().min(1).max(64),
            expectedUpdatedAt: z.string().datetime(),
            templateId: z.enum(["progressive_diagram","step_by_step","worked_equation","interactive_checkpoint","concept_reveal"]),
            position: z.number().int().min(0).max(23).optional(),
            overrides: z.object({
              title: z.string().trim().min(2).max(160).optional(),
              narration: z.string().trim().min(10).max(1200).optional(),
              onScreenText: z.string().trim().max(500).optional(),
              durationMs: z.number().int().min(2500).max(45000).optional(),
              visual: z.unknown().optional(),
              timeline: z.array(z.unknown()).max(48).optional(),
              interaction: z.unknown().optional(),
            }).strict().default({}),
          }).strict().parse(args);
          const template = getLessonSceneTemplate(input.templateId);
          if (!template) return res.json(rpcError(id, -32602, "Unknown lesson scene template."));
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before applying a template."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          if (storyboard.scenes.length >= 24) return res.json(rpcError(id, -32602, "A lesson cannot contain more than 24 scenes."));
          const position = input.position ?? Math.max(0, storyboard.scenes.length - 1);
          if (position > storyboard.scenes.length) return res.json(rpcError(id, -32602, "Scene insertion position cannot skip beyond the current scene list."));
          const scene = LessonSceneSchema.parse({ sceneType: template.sceneType, ...template.example, ...input.overrides });
          storyboard.scenes.splice(position, 0, scene);
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({
            where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt },
            data: { storyboardJson: JSON.stringify(normalized) },
          });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed while applying the scene template. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, templateId: input.templateId, insertedAt: position, sceneCount: normalized.scenes.length, scene, updatedAt: saved?.updatedAt };
          summary = "applied " + input.templateId + " scene template to lesson " + input.lessonId; break;
        }
        case "add_lesson_animation_action": {
          if (!scope(key, "animations:write")) return res.json(rpcError(id, -32003, "Missing animations:write scope."));
          const actionSchema = z.object({
            atMs: z.number().int().min(0).max(45000),
            action: z.enum(["reveal_item","highlight_item","reveal_step","emphasize_text","move_item","scale_item","rotate_item","fade_item"]),
            targetIndex: z.number().int().min(0).max(11).optional(), durationMs: z.number().int().min(100).max(10000).default(600), easing: z.enum(["linear","ease_in","ease_out","ease_in_out"]).default("linear"),
            x: z.number().min(-500).max(500).optional(), y: z.number().min(-500).max(500).optional(),
            scale: z.number().min(0.1).max(4).optional(), rotationDeg: z.number().min(-360).max(360).optional(), opacity: z.number().min(0).max(1).optional(),
          }).strict();
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneIndex: z.number().int().min(0).max(23), action: z.unknown() }).strict().parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before adding animation."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const scene = storyboard.scenes[input.sceneIndex];
          if (!scene) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          const action = actionSchema.parse(input.action);
          const candidate = { ...scene, timeline: [...scene.timeline, action] };
          const validatedScene = LessonSceneSchema.parse(candidate);
          storyboard.scenes[input.sceneIndex] = validatedScene;
          const normalizedStoryboard = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({
            where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt },
            data: { storyboardJson: JSON.stringify(normalizedStoryboard) },
          });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during animation update. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, updatedAt: true } });
          output = { lessonId: input.lessonId, sceneIndex: input.sceneIndex, action, updatedAt: saved?.updatedAt, timelineActionCount: normalizedStoryboard.scenes[input.sceneIndex].timeline.length };
          summary = "added animation action to lesson " + input.lessonId + " scene " + input.sceneIndex; break;
        }
        case "add_lesson_scene": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), position: z.number().int().min(0).max(24).optional(), scene: z.unknown() }).strict().parse(args);
          const scene = LessonSceneSchema.parse(input.scene);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before adding a scene."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const position = input.position ?? storyboard.scenes.length;
          if (position > storyboard.scenes.length) return res.json(rpcError(id, -32602, "Scene position cannot skip beyond the current scene list."));
          storyboard.scenes.splice(position, 0, scene);
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during scene insertion. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, insertedAt: position, sceneCount: normalized.scenes.length, updatedAt: saved?.updatedAt };
          summary = "inserted scene into lesson " + input.lessonId; break;
        }
        case "update_lesson_scene": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneIndex: z.number().int().min(0).max(23), scene: z.unknown() }).strict().parse(args);
          const scene = LessonSceneSchema.parse(input.scene);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before updating a scene."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          if (!storyboard.scenes[input.sceneIndex]) return res.json(rpcError(id, -32602, "Scene index does not exist."));
          storyboard.scenes[input.sceneIndex] = scene;
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during scene update. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, sceneIndex: input.sceneIndex, sceneCount: normalized.scenes.length, updatedAt: saved?.updatedAt };
          summary = "updated lesson " + input.lessonId + " scene " + input.sceneIndex; break;
        }
        case "reorder_lesson_scenes": {
          if (!scope(key, "lessons:write")) return res.json(rpcError(id, -32003, "Missing lessons:write scope."));
          const input = z.object({ lessonId: z.string().trim().min(1).max(64), expectedUpdatedAt: z.string().datetime(), sceneOrder: z.array(z.number().int().min(0).max(23)).min(3).max(24) }).strict().parse(args);
          const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { id: true, status: true, updatedAt: true, storyboardJson: true } });
          if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (draft.status !== "DRAFT") return res.json(rpcError(id, -32002, "Published lessons are immutable."));
          if (draft.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) return res.json(rpcError(id, -32009, "Lesson draft changed since it was read. Fetch it again before reordering."));
          const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
          const expected = Array.from({ length: storyboard.scenes.length }, (_, index) => index);
          if (input.sceneOrder.length !== expected.length || new Set(input.sceneOrder).size !== expected.length || [...input.sceneOrder].sort((a, b) => a - b).some((value, index) => value !== expected[index])) {
            return res.json(rpcError(id, -32602, "sceneOrder must be a complete permutation of every current scene index."));
          }
          storyboard.scenes = input.sceneOrder.map(index => storyboard.scenes[index]);
          const normalized = LessonStoryboardSchema.parse(storyboard);
          const updated = await db.lessonDraft.updateMany({ where: { id: input.lessonId, status: "DRAFT", updatedAt: draft.updatedAt }, data: { storyboardJson: JSON.stringify(normalized) } });
          if (updated.count !== 1) return res.json(rpcError(id, -32009, "Lesson draft changed during reorder. Fetch it again before retrying."));
          const saved = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { updatedAt: true } });
          output = { lessonId: input.lessonId, sceneOrder: input.sceneOrder, sceneCount: normalized.scenes.length, updatedAt: saved?.updatedAt };
          summary = "reordered scenes in lesson " + input.lessonId; break;
        }
        case "analyze_lesson_quality": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          const input = z.object({ script: z.unknown(), storyboard: z.unknown() }).strict().parse(args);
          const script = LessonScriptSchema.parse(input.script), storyboard = LessonStoryboardSchema.parse(input.storyboard);
          const issues: Array<{ severity: "warning" | "info"; code: string; message: string; sceneIndex?: number }> = [];
          const add = (severity: "warning" | "info", code: string, message: string, sceneIndex?: number) => issues.push({ severity, code, message, ...(sceneIndex === undefined ? {} : { sceneIndex }) });
          const narrationKeys = new Map<string, number[]>();
          const sceneTypes = new Set<string>();
          let timelineActionCount = 0, interactiveCheckpointCount = 0, exampleCount = 0;
          for (const [index, scene] of storyboard.scenes.entries()) {
            sceneTypes.add(scene.sceneType);
            timelineActionCount += scene.timeline.length;
            if (scene.sceneType === "checkpoint" && scene.interaction) interactiveCheckpointCount++;
            const normalizedNarration = scene.narration.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
            const duplicateIndexes = narrationKeys.get(normalizedNarration) ?? [];
            duplicateIndexes.push(index); narrationKeys.set(normalizedNarration, duplicateIndexes);
            if (scene.narration.trim().length < 55) add("warning", "thin_narration", "Narration is very short; explain the why, not only the label.", index);
            if (scene.onScreenText.length > 260) add("info", "dense_on_screen_text", "Consider splitting dense on-screen text into progressive reveals.", index);
            if (scene.sceneType === "diagram" && scene.visual.items.length < 3) add("info", "simple_diagram", "Consider adding a third meaningful element, label or connection if it improves the explanation.", index);
            if (scene.sceneType === "diagram" && scene.timeline.length === 0) add("warning", "static_diagram", "Diagram has no timeline cues; consider revealing or highlighting its parts progressively.", index);
            if (scene.sceneType === "step_sequence" && !scene.timeline.some(action => action.action === "reveal_step")) add("warning", "steps_not_sequenced", "Step sequence has no reveal_step cues; learners may see every step at once.", index);
            if (scene.sceneType === "checkpoint" && !scene.interaction) add("warning", "checkpoint_without_interaction", "Checkpoint has no structured interaction, answer feedback or retry behavior.", index);
          }
          for (const indexes of narrationKeys.values()) if (indexes.length > 1) add("warning", "repeated_narration", "Narration text is repeated in scenes " + indexes.join(", ") + ".");
          for (const section of script.sections) if (section.example.trim()) exampleCount++;
          if (script.groundingNotes.length === 0) add("warning", "missing_source_grounding", "Add syllabus references, textbook sections or reviewed source notes before human review.");
          if (exampleCount < Math.min(2, script.sections.length)) add("warning", "few_examples", "Add concrete worked examples to at least two lesson sections.");
          if (sceneTypes.size < 3) add("info", "low_visual_variety", "Use a mix of title, explanation, diagram, equation, step and checkpoint scenes where they fit the topic.");
          if (interactiveCheckpointCount === 0) add("warning", "no_interactive_checkpoint", "Add at least one structured checkpoint with feedback and retry behavior.");
          const durationMs = storyboard.scenes.reduce((sum, scene) => sum + scene.durationMs, 0);
          if (durationMs > 6 * 60 * 1000) add("info", "long_lesson", "Lesson is over six minutes; consider splitting it into shorter focused lessons.");
          const warningCount = issues.filter(issue => issue.severity === "warning").length;
          const score = Math.max(0, 100 - warningCount * 10 - issues.filter(issue => issue.severity === "info").length * 3);
          output = { valid: true, qualityScore: score, grade: score >= 85 ? "strong" : score >= 65 ? "needs_review" : "weak", metrics: { sceneCount: storyboard.scenes.length, sceneTypeCount: sceneTypes.size, durationMs, timelineActionCount, interactiveCheckpointCount, sectionCount: script.sections.length, sectionsWithExamples: exampleCount, groundingNoteCount: script.groundingNotes.length }, issues, note: "This is a deterministic heuristic audit, not a factuality check or substitute for subject-matter review." };
          summary = "audited lesson quality with score " + score; break;
        }
        case "get_lesson_authoring_guide": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          output = {
            workflow: ["Read syllabus/source material and record exact grounding notes.", "Write 2-8 measurable learning objectives.", "Create 2-12 concise teaching sections with worked examples.", "Build 3-24 scenes with a clear concept progression and a final checkpoint.", "Call get_lesson_scene_templates for reusable patterns; use diagrams or step sequences to teach processes, and add timeline cues that reveal one meaningful idea at a time.", "Add at least one interactive checkpoint with a correct answer, explanation, hint and retry policy.", "Use add_lesson_animation_actions for atomic timeline batches and replace_lesson_scene_timeline for retiming; duplicate_lesson_scene when reusing a scene.", "Run validate_lesson_draft, then analyze_lesson_quality, fix warnings and request human subject-matter review."],
            scriptContract: { required: ["title", "learningObjectives", "sections", "keyTakeaways"], optional: ["groundingNotes"], sectionFields: ["heading", "explanation", "example", "teacherCue"], objectives: "2-8 measurable outcomes; use verbs such as trace, compare, calculate, identify or explain." },
            storyboardContract: { sceneCount: "3-24", maxDurationMs: 480000, finalScene: "checkpoint", requiredVisualScene: "at least one diagram or step_sequence", sceneTypes: ["title_card", "text_reveal", "diagram", "equation", "step_sequence", "checkpoint"] },
            animationActions: ["reveal_item", "highlight_item", "reveal_step", "emphasize_text", "move_item", "scale_item", "rotate_item", "fade_item"],
            animationRules: ["Use timeline timestamps relative to the scene start.", "Keep actions deterministic and declarative; never include JavaScript, expressions, eval, HTML or executable code.", "Prefer reveal/highlight cues over constant movement.", "Use motion only to explain state changes; avoid decorative loops and excessive simultaneous motion.", "Diagram motion actions target existing visual.items; reveal_step targets visual.steps."],
            checkpointRules: ["Use structured interaction data on checkpoint scenes.", "Explain why the correct answer is correct and why common misconceptions fail.", "Include a hint that guides reasoning without revealing the answer.", "Do not treat client-visible answer keys as secure exam scoring."],
            accessibility: ["Keep labels readable and concise.", "Do not communicate meaning through color alone.", "Support captions/transcripts and reduced-motion behavior.", "Avoid flashing, rapid repeated movement and tiny touch targets."],
            review: ["AI-created lessons remain DRAFT until a human reviews factual accuracy, syllabus fit, source quality, answer keys, language, accessibility and asset licenses.", "Never invent citations or license metadata.", "The quality analyzer is heuristic and does not prove factual correctness."]
          };
          summary = "returned canonical lesson authoring guide"; break;
        }
        case "validate_lesson_draft": {
          if (!scope(key, "lessons:read")) return res.json(rpcError(id, -32003, "Missing lessons:read scope."));
          const input = z.object({
            lessonId: z.string().trim().min(1).max(64).optional(),
            script: z.unknown().optional(),
            storyboard: z.unknown().optional(),
          }).strict().refine((value) => value.lessonId ? value.script === undefined && value.storyboard === undefined : value.script !== undefined && value.storyboard !== undefined, {
            message: "Provide either lessonId or both script and storyboard.",
          }).parse(args);
          let scriptValue: unknown, storyboardValue: unknown;
          if (input.lessonId) {
            const draft = await db.lessonDraft.findUnique({ where: { id: input.lessonId }, select: { scriptJson: true, storyboardJson: true } });
            if (!draft) return res.json(rpcError(id, -32004, "Lesson draft not found."));
            scriptValue = JSON.parse(draft.scriptJson);
            storyboardValue = JSON.parse(draft.storyboardJson);
          } else {
            scriptValue = input.script;
            storyboardValue = input.storyboard;
          }
          const validated = validateLessonAuthoringContent(scriptValue, storyboardValue);
          output = { valid: true, title: validated.script.title, ...validated.metrics };
          summary = "validated lesson package with " + validated.metrics.sceneCount + " scenes"; break;
        }
        case "publish_lesson_draft": {
          if (!scope(key, "lessons:publish")) return res.json(rpcError(id, -32003, "Missing lessons:publish scope."));
          const input = z.object({
            lessonId: z.string().trim().min(1).max(64),
            expectedUpdatedAt: z.string().datetime(),
            confirm: z.literal(true),
          }).strict().parse(args);
          const result = await publishLessonDraft(db, input.lessonId, new Date(input.expectedUpdatedAt));
          if (result.status === "NOT_FOUND") return res.json(rpcError(id, -32004, "Lesson draft not found."));
          if (result.status === "NOT_DRAFT") return res.json(rpcError(id, -32002, "Only unpublished lesson drafts can be published."));
          if (result.status === "INVALID") return res.json(rpcError(id, -32602, "Lesson content failed canonical validation or title consistency checks."));
          if (result.status === "STALE" || result.status === "CONFLICT") return res.json(rpcError(id, -32009, "Lesson draft changed after review. Fetch it again and repeat human review before publishing."));
          output = { draft: result.draft, validation: result.metrics, humanConfirmationRequired: true };
          summary = "published human-reviewed lesson draft " + result.draft.id; break;
        }
        case "list_students": {
          if (!scope(key, "students:read")) return res.json(rpcError(id, -32003, "Missing students:read scope."));
          const input = z.object({ search: z.string().trim().max(120).optional(), accessStatus: z.enum(["PENDING","APPROVED","REJECTED"]).optional(), page: z.number().int().min(1).max(100000).default(1), limit: z.number().int().min(1).max(100).default(25) }).parse(args);
          const q = input.search?.trim();
          const baseWhere = { role: "STUDENT", NOT: { email: { endsWith: ".deleted.invalid" } }, ...(q ? { OR: [
            { fullName: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } },
            { registrationNumber: { contains: q, mode: "insensitive" as const } }, { collegeName: { contains: q, mode: "insensitive" as const } },
            { collegeCode: { contains: q, mode: "insensitive" as const } }, { branchName: { contains: q, mode: "insensitive" as const } },
          ] } : {}) };
          const where = { ...baseWhere, ...(input.accessStatus ? { accessStatus: input.accessStatus } : {}) };
          const [students,total] = await Promise.all([
            db.user.findMany({ where, select: { id:true,fullName:true,email:true,registrationNumber:true,collegeName:true,branchName:true,accessStatus:true,createdAt:true }, orderBy: [{ createdAt:"desc" },{ id:"desc" }], skip:(input.page-1)*input.limit, take:input.limit }),
            db.user.count({ where }),
          ]);
          output = { students, page:input.page, limit:input.limit, total, totalPages:Math.ceil(total/input.limit) }; summary = "listed "+students.length+" students"; break;
        }
        case "get_student_performance_for_review": {
          if (!scope(key, "students:review")) return res.json(rpcError(id, -32003, "Missing students:review scope."));
          const input = z.object({ studentId: z.number().int().positive(), modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/).default("student_readiness") }).parse(args);
          const student = await db.user.findFirst({ where: { id: input.studentId, role: "STUDENT", accessStatus: "APPROVED", NOT: { email: { endsWith: ".deleted.invalid" } } }, select: { id: true, fullName: true, collegeName: true, branchName: true } });
          if (!student) return res.json(rpcError(id, -32004, "Approved student not found."));
          const performance = await getPerformanceOverview(db, student.id);
          const activeModel = await db.registeredModel.findFirst({ where: { modelId: input.modelId, isActive: true }, select: { modelId: true, version: true, artifactJson: true } });
          let modelInference: { status: "NOT_CONFIGURED" | "FEATURE_SCHEMA_UNSUPPORTED" | "PREDICTED"; modelId?: string; version?: number; prediction?: unknown };
          if (!activeModel) {
            modelInference = { status: "NOT_CONFIGURED", modelId: input.modelId };
          } else {
            const metadata = JSON.parse(activeModel.artifactJson) as { modelArtifact?: { encoders?: { name?: string; type?: string }[] } };
            const encoders = metadata.modelArtifact?.encoders;
            const featureValues: Record<string, number> = {
              practice_completed_attempts: performance.practice.completedAttempts,
              practice_accuracy: performance.practice.accuracy ?? 0,
              practice_questions_answered: performance.practice.correct + performance.practice.incorrect,
              practice_correct: performance.practice.correct,
              practice_incorrect: performance.practice.incorrect,
              practice_unanswered: performance.practice.unanswered,
              formal_exam_submissions: performance.formalExams.submissions,
              formal_exam_graded: performance.formalExams.graded,
              formal_exam_review_required: performance.formalExams.reviewRequired,
              formal_exam_score_percentage: performance.formalExams.scorePercentage ?? 0,
              formal_exam_score: performance.formalExams.score,
              formal_exam_maximum_score: performance.formalExams.maximumScore,
            };
            const aliases: Record<string, string> = {
              completedattempts: "practice_completed_attempts", completedtests: "practice_completed_attempts", practicecompletedattempts: "practice_completed_attempts", practicecompletedtests: "practice_completed_attempts",
              practiceaccuracy: "practice_accuracy", accuracy: "practice_accuracy",
              questionsanswered: "practice_questions_answered", practicequestionsanswered: "practice_questions_answered",
              correct: "practice_correct", practicecorrect: "practice_correct",
              incorrect: "practice_incorrect", practiceincorrect: "practice_incorrect",
              unanswered: "practice_unanswered", practiceunanswered: "practice_unanswered",
              formalsubmissions: "formal_exam_submissions", formalexamsubmissions: "formal_exam_submissions",
              gradedexams: "formal_exam_graded", formalexamgraded: "formal_exam_graded",
              reviewrequired: "formal_exam_review_required", formalexamreviewrequired: "formal_exam_review_required",
              formalscorepercentage: "formal_exam_score_percentage", formalexamscorepercentage: "formal_exam_score_percentage",
              formalscore: "formal_exam_score", formalexamscore: "formal_exam_score",
              formalmaximumscore: "formal_exam_maximum_score", formalexammaximumscore: "formal_exam_maximum_score",
            };
            const features: Record<string, unknown> = {};
            let supported = Array.isArray(encoders) && encoders.length > 0;
            for (const encoder of encoders ?? []) {
              const normalized = (encoder.name ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
              const source = aliases[normalized];
              if (!source || encoder.type !== "number") { supported = false; break; }
              features[encoder.name!] = featureValues[source];
            }
            if (!supported) {
              modelInference = { status: "FEATURE_SCHEMA_UNSUPPORTED", modelId: activeModel.modelId, version: activeModel.version };
            } else {
              const prediction = await predictActiveModel(db, input.modelId, features);
              modelInference = prediction
                ? { status: "PREDICTED", modelId: prediction.modelId, version: prediction.version, prediction: prediction.prediction }
                : { status: "NOT_CONFIGURED", modelId: input.modelId };
            }
          }
          output = { student, performance, modelInference, reviewGuidance: { baseReviewOnObservedCountsAndAccuracy: true, doNotTreatUnansweredAsIncorrect: true, separatePracticeFromFormalExams: true, mentionInsufficientEvidenceWhereApplicable: true, modelPredictionIsSupplementaryNotAGrade: true } };
          summary = "retrieved performance evidence for student " + student.id; break;
        }
        case "send_student_performance_review": {
          if (!scope(key, "students:review")) return res.json(rpcError(id, -32003, "Missing students:review scope."));
          const input = z.object({ studentId: z.number().int().positive(), title: z.string().trim().min(3).max(120), message: z.string().trim().min(20).max(3000), confirm: z.literal(true) }).parse(args);
          const student = await db.user.findFirst({ where: { id: input.studentId, role: "STUDENT", accessStatus: "APPROVED", NOT: { email: { endsWith: ".deleted.invalid" } } }, select: { id: true } });
          if (!student) return res.json(rpcError(id, -32004, "Approved student not found."));
          const notification = await db.studentNotification.create({ data: { userId: student.id, kind: "PERFORMANCE_REVIEW", title: input.title, message: input.message, href: "/analytics", dedupeKey: "admin-performance-review-" + student.id + "-" + randomUUID() }, select: { id: true, userId: true, kind: true, title: true, createdAt: true } });
          output = { sent: true, notification, message: "Performance review delivered to the student's in-app notification inbox." };
          summary = "sent performance review notification to student " + student.id; break;
        }
        case "set_student_access_status": {
          if (!scope(key, "students:manage")) return res.json(rpcError(id, -32003, "Missing students:manage scope."));
          const input = z.object({ studentId:z.number().int().positive(), accessStatus:z.enum(["PENDING","APPROVED","REJECTED"]), confirm:z.literal(true) }).parse(args);
          const existing = await db.user.findFirst({ where:{ id:input.studentId,role:"STUDENT",NOT:{email:{endsWith:".deleted.invalid"}} }, select:{id:true,accessStatus:true} });
          if (!existing) return res.json(rpcError(id,-32004,"Student not found."));
          const student = await db.user.update({ where:{id:input.studentId}, data:{accessStatus:input.accessStatus,...(existing.accessStatus!==input.accessStatus?{sessionVersion:{increment:1}}:{})}, select:{id:true,accessStatus:true} });
          output = { student }; summary = "changed student "+student.id+" access to "+student.accessStatus; break;
        }
        case "update_student_profile": {
          if (!scope(key, "students:manage")) return res.json(rpcError(id, -32003, "Missing students:manage scope."));
          const input = z.object({ studentId:z.number().int().positive(), confirm:z.literal(true), patch:z.object({
            fullName:z.string().trim().min(2).max(100).optional(), email:z.string().email().trim().toLowerCase().max(254).optional(),
            collegeName:z.string().trim().max(180).nullable().optional(), collegeCode:z.string().trim().max(20).nullable().optional(),
            postalPin:z.string().trim().max(20).nullable().optional(), branchName:z.string().trim().max(120).nullable().optional(),
            branchCode:z.string().trim().max(20).nullable().optional(),
            registrationNumber:z.preprocess(value=>value===""?null:value,z.string().trim().regex(/^\d{5}-[A-Z]{1,3}-\d{3}$/i,"Enter a valid diploma registration number.").nullable().optional()),
          }).strict().refine(value=>Object.keys(value).length>0,"Provide at least one profile field.") }).parse(args);
          const existing = await db.user.findFirst({ where:{id:input.studentId,role:"STUDENT",NOT:{email:{endsWith:".deleted.invalid"}}},select:{id:true,email:true} });
          if (!existing) return res.json(rpcError(id,-32004,"Student not found."));
          const student = await db.user.update({ where:{id:input.studentId}, data:{...input.patch,...(input.patch.email && input.patch.email!==existing.email?{sessionVersion:{increment:1}}:{})}, select:{id:true,fullName:true,email:true,collegeName:true,collegeCode:true,postalPin:true,branchName:true,branchCode:true,registrationNumber:true,accessStatus:true} });
          output = { student }; summary = "updated student "+student.id+" profile"; break;
        }
        case "remove_student_account": {
          if (!scope(key, "students:manage")) return res.json(rpcError(id, -32003, "Missing students:manage scope."));
          const input = z.object({studentId:z.number().int().positive(),confirm:z.literal(true)}).parse(args);
          const existing = await db.user.findFirst({where:{id:input.studentId,role:"STUDENT",NOT:{email:{endsWith:".deleted.invalid"}}},select:{id:true}});
          if (!existing) return res.json(rpcError(id,-32004,"Student not found."));
          await db.user.update({where:{id:input.studentId},data:{
            email:`deleted-${input.studentId}-${randomUUID()}@account.deleted.invalid`,passwordHash:`deleted:${randomUUID()}`,fullName:"Deleted student",
            collegeName:null,collegeCode:null,postalPin:null,branchName:null,branchCode:null,registrationNumber:null,
            accessStatus:"REJECTED",sessionVersion:{increment:1},
          }});
          output = { removed:true, studentId:input.studentId, message:"Account anonymized and sessions invalidated. Linked academic records are retained." }; summary = "anonymized student "+input.studentId; break;
        }
        case "search_question_bank": {
          if (!scope(key,"questions:read")) return res.json(rpcError(id,-32003,"Missing questions:read scope."));
          const input=z.object({search:z.string().max(200).optional(),subject:z.string().max(100).optional(),topic:z.string().max(100).optional(),reviewStatus:z.enum(["DRAFT","APPROVED","REJECTED","DELETED"]).optional(),audienceScope:z.enum(["ALL","COLLEGE","BRANCH","STUDENTS"]).optional(),targetBranchCode:z.string().max(40).optional(),targetBranchName:z.string().max(160).optional(),limit:z.number().int().min(1).max(100).default(50)}).parse(args);
          const questions=await db.question.findMany({where:{...(input.subject?{subject:{name:input.subject}}:{}),...(input.topic?{topic:{name:input.topic}}:{}),...(input.reviewStatus?{reviewStatus:input.reviewStatus}:{reviewStatus:{not:"DELETED"}}),...(input.audienceScope?{audienceScope:input.audienceScope}:{}),...(input.targetBranchCode?{targetBranchCode:input.targetBranchCode}:{}),...(input.targetBranchName?{targetBranchName:input.targetBranchName}:{}),...(input.search?{text:{contains:input.search,mode:"insensitive"}}:{})},take:input.limit,orderBy:{createdAt:"desc"},include:{subject:{select:{name:true}},topic:{select:{name:true}}}});
          output={questions:questions.map(q=>({id:q.id,subject:q.subject.name,topic:q.topic?.name??"General",text:q.text,options:JSON.parse(q.options),correctIndex:q.correctIndex,explanation:q.explanation,source:q.source,difficulty:q.difficulty,reviewStatus:q.reviewStatus,audienceScope:q.audienceScope,targetBranchCode:q.targetBranchCode,targetBranchName:q.targetBranchName}))};summary="searched questions";break;
        }
        case "get_question_details": {
          if (!scope(key, "questions:read")) return res.json(rpcError(id, -32003, "Missing questions:read scope."));
          const input = z.object({ ids: z.array(z.number().int().positive()).min(1).max(100) }).refine(v => new Set(v.ids).size === v.ids.length, { message: "Question IDs must be unique." }).parse(args);
          const rows = await db.question.findMany({ where: { id: { in: input.ids } }, include: { subject: { select: { name: true } }, topic: { select: { name: true } } } });
          const byId = new Map(rows.map(q => [q.id, q]));
          output = { questions: input.ids.map(id => { const q = byId.get(id); return q ? { id: q.id, subject: q.subject.name, topic: q.topic?.name ?? "General", text: q.text, questionType: q.questionType, promptData: JSON.parse(q.promptData), options: JSON.parse(q.options), correctIndex: q.correctIndex, answerData: JSON.parse(q.answerData), explanation: q.explanation, source: q.source, difficulty: q.difficulty, reviewStatus: q.reviewStatus, audienceScope: q.audienceScope, targetCollegeCode: q.targetCollegeCode, targetCollegeName: q.targetCollegeName, targetBranchCode: q.targetBranchCode, targetBranchName: q.targetBranchName, targetStudentIds: JSON.parse(q.targetStudentIdsJson), createdAt: q.createdAt } : { id, missing: true }; }) };
          summary = "retrieved details for " + rows.length + " questions"; break;
        }
        case "analyze_question_bank_quality": {
          if (!scope(key, "questions:read")) return res.json(rpcError(id, -32003, "Missing questions:read scope."));
          const input = z.object({ subject: z.string().trim().max(100).optional(), topic: z.string().trim().max(100).optional(), reviewStatus: z.enum(["DRAFT","APPROVED","REJECTED","DELETED"]).optional(), targetBranchCode: z.string().trim().max(40).optional(), limit: z.number().int().min(1).max(2000).default(1000) }).parse(args);
          const rows = await db.question.findMany({ where: { ...(input.subject ? { subject: { name: input.subject } } : {}), ...(input.topic ? { topic: { name: input.topic } } : {}), ...(input.reviewStatus ? { reviewStatus: input.reviewStatus } : {}), ...(input.targetBranchCode ? { targetBranchCode: input.targetBranchCode } : {}) }, take: input.limit, orderBy: { id: "asc" }, select: { id: true, text: true, questionType: true, explanation: true, source: true, difficulty: true, reviewStatus: true, subject: { select: { name: true } }, topic: { select: { name: true } } } });
          const normalize = (value: string) => value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
          const seen = new Map<string, number[]>();
          const difficulties: Record<string, number> = {}, types: Record<string, number> = {}, subjects: Record<string, number> = {}, topics: Record<string, number> = {};
          const issues: { id: number; issue: string; text: string }[] = [];
          let missingSource = 0, missingExplanation = 0, shortPrompt = 0;
          for (const q of rows) {
            difficulties[q.difficulty] = (difficulties[q.difficulty] ?? 0) + 1; types[q.questionType] = (types[q.questionType] ?? 0) + 1;
            subjects[q.subject.name] = (subjects[q.subject.name] ?? 0) + 1; const topic = q.topic?.name ?? "General"; topics[topic] = (topics[topic] ?? 0) + 1;
            const normalized = normalize(q.text); if (normalized.length >= 12) { const ids = seen.get(normalized) ?? []; ids.push(q.id); seen.set(normalized, ids); }
            const add = (issue: string) => { if (issues.length < 100) issues.push({ id: q.id, issue, text: q.text.slice(0, 240) }); };
            if (!q.source.trim() || q.source.trim().toUpperCase() === "NEEDS HUMAN REVIEW") { missingSource++; add("missing_or_placeholder_source"); }
            if (!q.explanation.trim()) { missingExplanation++; add("missing_explanation"); }
            if (normalized.length < 25) { shortPrompt++; add("very_short_prompt"); }
          }
          const duplicateGroups = [...seen.entries()].filter(([,ids]) => ids.length > 1).map(([normalizedText,ids]) => ({ questionIds: ids, normalizedText: normalizedText.slice(0,240) }));
          for (const group of duplicateGroups) {
            for (const questionId of group.questionIds) {
              if (issues.length < 100 && !issues.some(issue => issue.id === questionId && issue.issue === "normalized_duplicate_prompt")) {
                issues.push({ id: questionId, issue: "normalized_duplicate_prompt", text: group.normalizedText });
              }
            }
          }
          output = { scanned: rows.length, truncated: rows.length === input.limit, filters: input, metrics: { missingSource, missingExplanation, shortPrompt, duplicateGroups: duplicateGroups.length, duplicateQuestionCount: duplicateGroups.reduce((sum,g)=>sum+g.questionIds.length,0), difficultyDistribution: difficulties, questionTypeDistribution: types, subjectDistribution: subjects, topicDistribution: topics }, duplicateGroups: duplicateGroups.slice(0,100), issues };
          summary = "audited question bank quality across " + rows.length + " questions"; break;
        }
        case "create_questions": {
          if(!scope(key,"questions:create"))return res.json(rpcError(id,-32003,"Missing questions:create scope."));
          const audienceInput=z.object({
            audienceScope:z.enum(["ALL","COLLEGE","BRANCH","STUDENTS"]).optional(),
            targetCollegeCode:z.string().trim().max(40).optional(),targetCollegeName:z.string().trim().max(160).optional(),
            targetBranchCode:z.string().trim().max(40).optional(),targetBranchName:z.string().trim().max(160).optional(),
            targetStudentIds:z.array(z.number().int().positive()).max(500).optional(),
          }).optional().parse(args.audience);
          const audience={...audienceInput,
            ...(audienceInput?.targetBranchCode||audienceInput?.targetBranchName?{audienceScope:audienceInput.audienceScope??"BRANCH"}:{}),
          };
          const input=z.object({questions:z.array(z.record(z.string(),z.unknown())).min(1).max(100)}).parse(args);
          output=await importFromJson(db,input.questions,{audience});summary="created question drafts";break;
        }
        case "import_questions": {
          if(!scope(key,"questions:create"))return res.json(rpcError(id,-32003,"Missing questions:create scope."));
          const input=z.object({
            format:z.enum(["csv","json"]),content:z.string().min(1).max(8_000_000),
            audience:z.object({
              audienceScope:z.enum(["ALL","COLLEGE","BRANCH","STUDENTS"]).optional(),
              targetCollegeCode:z.string().trim().max(40).optional(),targetCollegeName:z.string().trim().max(160).optional(),
              targetBranchCode:z.string().trim().max(40).optional(),targetBranchName:z.string().trim().max(160).optional(),
              targetStudentIds:z.array(z.number().int().positive()).max(500).optional(),
            }).optional(),
          }).parse(args);
          const audience={...input.audience,
            ...(input.audience?.targetBranchCode||input.audience?.targetBranchName?{audienceScope:input.audience.audienceScope??"BRANCH"}:{}),
          };
          if(input.format==="csv") output=await importFromCsv(db,input.content,{audience});
          else {
            let payload:unknown;
            try{payload=JSON.parse(input.content);}catch{return res.json(rpcError(id,-32602,"Question JSON content must be a valid JSON array."));}
            output=await importFromJson(db,payload,{audience});
          }
          summary="imported branch-aware question drafts";break;
        }
        case "approve_questions": {
          if(!scope(key,"questions:review"))return res.json(rpcError(id,-32003,"Missing questions:review scope."));
          const input=z.object({ids:z.array(z.number().int().positive()).min(1).max(200),confirm:z.literal(true)}).parse(args);
          if(new Set(input.ids).size!==input.ids.length)return res.json(rpcError(id,-32602,"Question IDs must be unique."));
          const rows=await db.question.findMany({where:{id:{in:input.ids}},select:{id:true,source:true,reviewStatus:true}});
          if(rows.length!==input.ids.length)return res.json(rpcError(id,-32004,"One or more question IDs were not found."));
          if(rows.some(q=>q.reviewStatus!=="DRAFT"||!q.source.trim()||q.source.trim().toUpperCase()==="NEEDS HUMAN REVIEW"))return res.json(rpcError(id,-32002,"Only sourced draft questions can be approved."));
          const result=await db.question.updateMany({where:{id:{in:input.ids},reviewStatus:"DRAFT"},data:{reviewStatus:"APPROVED"}});
          output={approved:result.count};summary="approved "+result.count+" sourced drafts";break;
        }
        case "edit_question": {
          if (!scope(key, "questions:review")) return res.json(rpcError(id, -32003, "Missing questions:review scope."));
          const input = z.object({ id: z.number().int().positive(), patch: z.object({
            subject: z.string().trim().min(1).max(100).optional(), topic: z.string().trim().min(1).max(100).optional(),
            text: z.string().trim().min(1).max(5000).optional(), options: z.array(z.string().trim()).optional(),
            correctIndex: z.number().int().min(0).optional(), explanation: z.string().max(5000).optional(),
            source: z.string().max(500).optional(), difficulty: z.enum(["easy","medium","hard"]).optional(),
            questionType: z.enum(["mcq","multi_select","true_false","fill_blank","numeric","matching"]).optional(),
            promptData: z.record(z.string(),z.unknown()).optional(), answerData: z.record(z.string(),z.unknown()).optional(),
          }).refine(value => Object.keys(value).length > 0) }).parse(args);
          const existing = await db.question.findUnique({ where: { id: input.id }, include: { subject: true, topic: true } });
          if (!existing) return res.json(rpcError(id, -32004, "Question not found."));
          const merged = QuestionInputSchema.parse({
            subject: input.patch.subject ?? existing.subject.name, topic: input.patch.topic ?? existing.topic?.name ?? "General",
            text: input.patch.text ?? existing.text, options: input.patch.options ?? JSON.parse(existing.options),
            correctIndex: input.patch.correctIndex ?? existing.correctIndex, explanation: input.patch.explanation ?? existing.explanation,
            source: input.patch.source ?? existing.source, difficulty: input.patch.difficulty ?? existing.difficulty,
            questionType: input.patch.questionType ?? existing.questionType, promptData: input.patch.promptData ?? JSON.parse(existing.promptData),
            answerData: input.patch.answerData ?? JSON.parse(existing.answerData),
          });
          const subject = await db.subject.upsert({ where: { name: merged.subject }, create: { name: merged.subject }, update: {} });
          const topic = await db.topic.upsert({ where: { subjectId_name: { subjectId: subject.id, name: merged.topic } }, create: { subjectId: subject.id, name: merged.topic }, update: {} });
          const question = await db.question.update({ where: { id: existing.id }, data: {
            subjectId: subject.id, topicId: topic.id, text: merged.text, options: encodeOptions(merged.options),
            correctIndex: merged.correctIndex, explanation: merged.explanation, source: merged.source, difficulty: merged.difficulty,
            questionType: merged.questionType, promptData: JSON.stringify(merged.promptData), answerData: JSON.stringify(merged.answerData), questionHash: hashQuestion(merged.text),
          }, select: { id: true, text: true, reviewStatus: true } });
          output = { question }; summary = "edited question " + question.id; break;
        }
        case "delete_questions": {
          if (!scope(key, "questions:review")) return res.json(rpcError(id, -32003, "Missing questions:review scope."));
          const input = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), confirm: z.literal(true) }).parse(args);
          if (new Set(input.ids).size !== input.ids.length) return res.json(rpcError(id, -32602, "Question IDs must be unique."));
          const rows = await db.question.findMany({ where: { id: { in: input.ids } }, select: { id: true, reviewStatus: true } });
          if (rows.length !== input.ids.length) return res.json(rpcError(id, -32004, "One or more question IDs were not found."));
          if (rows.some(q => q.reviewStatus === "DELETED")) return res.json(rpcError(id, -32002, "One or more questions are already in Trash."));
          const result = await db.question.updateMany({ where: { id: { in: input.ids }, reviewStatus: { not: "DELETED" } }, data: { reviewStatus: "DELETED" } });
          output = { movedToTrash: result.count, ids: input.ids }; summary = "moved " + result.count + " questions to Trash"; break;
        }
        case "restore_questions": {
          if (!scope(key, "questions:review")) return res.json(rpcError(id, -32003, "Missing questions:review scope."));
          const input = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), reviewStatus: z.enum(["DRAFT","APPROVED","REJECTED"]), confirm: z.literal(true) }).parse(args);
          if (new Set(input.ids).size !== input.ids.length) return res.json(rpcError(id, -32602, "Question IDs must be unique."));
          const rows = await db.question.findMany({ where: { id: { in: input.ids }, reviewStatus: "DELETED" }, select: { id: true, source: true } });
          if (rows.length !== input.ids.length) return res.json(rpcError(id, -32004, "One or more selected questions are not in Trash."));
          if (input.reviewStatus === "APPROVED" && rows.some(q => !q.source.trim() || q.source.trim().toUpperCase() === "NEEDS HUMAN REVIEW")) return res.json(rpcError(id, -32002, "Cannot restore as APPROVED: every question needs a real source."));
          const result = await db.question.updateMany({ where: { id: { in: input.ids }, reviewStatus: "DELETED" }, data: { reviewStatus: input.reviewStatus } });
          output = { restored: result.count, reviewStatus: input.reviewStatus, ids: input.ids }; summary = "restored " + result.count + " questions from Trash"; break;
        }
        case "permanently_delete_questions": {
          if (!scope(key, "questions:review")) return res.json(rpcError(id, -32003, "Missing questions:review scope."));
          const input = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), confirm: z.literal(true) }).parse(args);
          if (new Set(input.ids).size !== input.ids.length) return res.json(rpcError(id, -32602, "Question IDs must be unique."));
          const rows = await db.question.findMany({ where: { id: { in: input.ids }, reviewStatus: "DELETED" }, select: { id: true } });
          if (rows.length !== input.ids.length) return res.json(rpcError(id, -32004, "Only questions already in Trash can be permanently deleted."));
          const [answers, snapshots, stats, lessons, pathAnswers, reviews] = await Promise.all([
            db.attemptAnswer.findMany({ where: { questionId: { in: input.ids } }, select: { questionId: true }, distinct: ["questionId"] }),
            db.examVersionQuestion.findMany({ where: { sourceQuestionId: { in: input.ids } }, select: { sourceQuestionId: true }, distinct: ["sourceQuestionId"] }),
            db.stat.findMany({ where: { questionId: { in: input.ids } }, select: { questionId: true }, distinct: ["questionId"] }),
            db.lessonQuestion.findMany({ where: { questionId: { in: input.ids } }, select: { questionId: true }, distinct: ["questionId"] }),
            db.pathAnswer.findMany({ where: { questionId: { in: input.ids } }, select: { questionId: true }, distinct: ["questionId"] }),
            db.userQuestionReview.findMany({ where: { questionId: { in: input.ids } }, select: { questionId: true }, distinct: ["questionId"] }),
          ]);
          const referenced = new Set([...answers.map(x=>x.questionId), ...snapshots.map(x=>x.sourceQuestionId), ...stats.map(x=>x.questionId), ...lessons.map(x=>x.questionId), ...pathAnswers.map(x=>x.questionId), ...reviews.map(x=>x.questionId)].filter((x): x is number => x !== null));
          if (referenced.size) return res.json(rpcError(id, -32002, "Permanent deletion blocked because questions are referenced by attempts, exam snapshots, statistics, lessons, learning paths or reviews. IDs: " + [...referenced].join(", ") + ". Keep them in Trash; their history is preserved."));
          const result = await db.question.deleteMany({ where: { id: { in: input.ids }, reviewStatus: "DELETED" } });
          output = { permanentlyDeleted: result.count, ids: input.ids }; summary = "permanently deleted " + result.count + " trashed questions"; break;
        }
        case "reject_questions": {
          if (!scope(key, "questions:review")) return res.json(rpcError(id, -32003, "Missing questions:review scope."));
          const input = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), confirm: z.literal(true) }).parse(args);
          if (new Set(input.ids).size !== input.ids.length) return res.json(rpcError(id, -32602, "Question IDs must be unique."));
          const result = await db.question.updateMany({ where: { id: { in: input.ids }, reviewStatus: "DRAFT" }, data: { reviewStatus: "REJECTED" } });
          output = { rejected: result.count }; summary = "rejected " + result.count + " drafts"; break;
        }
        case "get_question_paper_details": {
          if (!scope(key, "papers:read")) return res.json(rpcError(id, -32003, "Missing papers:read scope."));
          const input = z.object({ examId: z.string().min(1), version: z.number().int().positive().optional() }).parse(args);
          const exam = await db.exam.findUnique({ where: { id: input.examId }, include: { versions: { ...(input.version ? { where: { version: input.version } } : {}), orderBy: { version: "desc" }, include: { questions: { orderBy: { position: "asc" } }, _count: { select: { assignments: true } }, assignments: { select: { status: true, submission: { select: { status: true } } } } } } } });
          if (!exam) return res.json(rpcError(id, -32004, "Exam not found."));
          output = { exam: { id: exam.id, title: exam.title, description: exam.description, status: exam.status, createdAt: exam.createdAt, versions: exam.versions.map(v => { const assignmentStatuses: Record<string, number> = {}, submissionStatuses: Record<string, number> = {}; for (const a of v.assignments) { assignmentStatuses[a.status] = (assignmentStatuses[a.status] ?? 0) + 1; if (a.submission) submissionStatuses[a.submission.status] = (submissionStatuses[a.submission.status] ?? 0) + 1; } return { id: v.id, version: v.version, publishedAt: v.publishedAt, durationMinutes: v.durationMinutes, instructions: v.instructions, shuffleQuestions: v.shuffleQuestions, shuffleOptions: v.shuffleOptions, integrityLevel: v.integrityLevel, requireSecureClient: v.requireSecureClient, maxViolations: v.maxViolations, autoTerminate: v.autoTerminate, questionCount: v.questions.length, assignmentCount: v._count.assignments, assignmentStatuses, submissionStatuses, questions: v.questions.map(q => ({ id: q.id, sourceQuestionId: q.sourceQuestionId, position: q.position, subject: q.subject, topic: q.topic, text: q.text, options: JSON.parse(q.options), correctIndex: q.correctIndex, explanation: q.explanation, marks: q.marks, negativeMarks: q.negativeMarks })) }; }) } };
          summary = "retrieved exam paper " + exam.id; break;
        }
        case "analyze_question_paper": {
          if (!scope(key, "papers:read")) return res.json(rpcError(id, -32003, "Missing papers:read scope."));
          const input = z.object({ examId: z.string().min(1), version: z.number().int().positive().optional() }).parse(args);
          const exam = await db.exam.findUnique({ where: { id: input.examId }, include: { versions: { ...(input.version ? { where: { version: input.version } } : {}), orderBy: { version: "desc" }, take: 1, include: { questions: { orderBy: { position: "asc" } }, _count: { select: { assignments: true } }, assignments: { select: { status: true, submission: { select: { status: true } } } } } } } });
          if (!exam) return res.json(rpcError(id, -32004, "Exam not found."));
          const v = exam.versions[0]; if (!v) return res.json(rpcError(id, -32004, "Requested exam version not found."));
          const subjectCounts: Record<string, number> = {}, topicCounts: Record<string, number> = {}, issueCounts: Record<string, number> = {};
          const seen = new Map<string, number[]>(); let totalMarks = 0, maxNegativeMarks = 0, missingExplanation = 0, invalidMarks = 0, shortPrompts = 0;
          const issues: { position: number; issue: string; text: string }[] = [];
          const addIssue = (position: number, issue: string, text: string) => { issueCounts[issue] = (issueCounts[issue] ?? 0) + 1; if (issues.length < 100) issues.push({ position, issue, text: text.slice(0,240) }); };
          for (const q of v.questions) {
            subjectCounts[q.subject] = (subjectCounts[q.subject] ?? 0) + 1; const topic = q.topic ?? "General"; topicCounts[topic] = (topicCounts[topic] ?? 0) + 1;
            totalMarks += q.marks; maxNegativeMarks += q.negativeMarks;
            const normalized = q.text.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim(); if (normalized.length >= 12) { const ids = seen.get(normalized) ?? []; ids.push(q.position); seen.set(normalized,ids); }
            if (!q.explanation.trim()) { missingExplanation++; addIssue(q.position,"missing_explanation",q.text); }
            if (!Number.isFinite(q.marks) || q.marks <= 0 || !Number.isFinite(q.negativeMarks) || q.negativeMarks < 0 || q.negativeMarks > q.marks) { invalidMarks++; addIssue(q.position,"invalid_marks",q.text); }
            if (normalized.length < 25) { shortPrompts++; addIssue(q.position,"very_short_prompt",q.text); }
            if (q.correctIndex < 0 || (JSON.parse(q.options) as unknown[]).length > 0 && q.correctIndex >= (JSON.parse(q.options) as unknown[]).length) addIssue(q.position,"invalid_correct_answer_index",q.text);
          }
          const duplicateGroups = [...seen.entries()].filter(([,positions])=>positions.length>1).map(([text,positions])=>({positions,normalizedText:text.slice(0,240)}));
          for (const group of duplicateGroups) for (const position of group.positions) if (issues.length < 100 && !issues.some(issue=>issue.position===position&&issue.issue==="duplicate_prompt")) addIssue(position,"duplicate_prompt",group.normalizedText);
          const assignmentStatuses: Record<string,number> = {}, submissionStatuses: Record<string,number> = {}; for (const a of v.assignments) { assignmentStatuses[a.status]=(assignmentStatuses[a.status]??0)+1; if(a.submission)submissionStatuses[a.submission.status]=(submissionStatuses[a.submission.status]??0)+1; }
          const estimatedMinutes = Math.ceil(v.questions.length * 1.5);
          output = { exam: { id: exam.id, title: exam.title, status: exam.status }, version: { id: v.id, number: v.version, publishedAt: v.publishedAt, durationMinutes: v.durationMinutes, questionCount: v.questions.length }, quality: { totalMarks, totalNegativeMarks: maxNegativeMarks, subjectDistribution: subjectCounts, topicDistribution: topicCounts, missingExplanation, invalidMarks, shortPrompts, duplicatePromptGroups: duplicateGroups.length, estimatedMinutes, durationMayBeTight: estimatedMinutes > v.durationMinutes, issueCounts, issues }, delivery: { assignments: v._count.assignments, assignmentStatuses, submissionStatuses } };
          summary = "analyzed exam paper " + exam.id + " version " + v.version; break;
        }
        case "create_question_paper": {
          if(!scope(key,"papers:create"))return res.json(rpcError(id,-32003,"Missing papers:create scope."));
          const input=z.object({title:z.string().trim().min(2).max(120),description:z.string().max(2000).default(""),instructions:z.string().max(5000).default(""),questionIds:z.array(z.number().int().positive()).min(1).max(200),durationMinutes:z.number().int().min(1).max(600),marks:z.number().min(0).max(100).default(1),negativeMarks:z.number().min(0).max(100).default(0)}).parse(args);
          if(new Set(input.questionIds).size!==input.questionIds.length)return res.json(rpcError(id,-32602,"Question IDs must be unique."));
          const questions=await db.question.findMany({where:{id:{in:input.questionIds},reviewStatus:"APPROVED"},include:{subject:true,topic:true}});
          if(questions.length!==input.questionIds.length)return res.json(rpcError(id,-32002,"Every selected question must exist and be approved."));
          const byId=new Map(questions.map(q=>[q.id,q]));
          const created=await db.$transaction(async tx=>{
            const exam=await tx.exam.create({data:{title:input.title,description:input.description,createdById:key.userId}});
            const version=await tx.examVersion.create({data:{examId:exam.id,version:1,instructions:input.instructions,durationMinutes:input.durationMinutes,shuffleQuestions:false,shuffleOptions:false}});
            await tx.examVersionQuestion.createMany({data:input.questionIds.map((qid,position)=>{const q=byId.get(qid)!;return{examVersionId:version.id,sourceQuestionId:q.id,position,subject:q.subject.name,topic:q.topic?.name??null,text:q.text,options:JSON.stringify(JSON.parse(q.options)),correctIndex:q.correctIndex,explanation:q.explanation,marks:input.marks,negativeMarks:input.negativeMarks};})});
            return {id:exam.id,title:exam.title,version:1,questions:input.questionIds.length,status:"DRAFT"};
          });output={paper:created};summary="created unpublished exam draft";break;
        }
        case "publish_question_paper": {
          if (!scope(key, "papers:publish")) return res.json(rpcError(id, -32003, "Missing papers:publish scope."));
          const input = z.object({ examId: z.string().min(1), confirm: z.literal(true) }).parse(args);
          const exam = await db.exam.findUnique({ where: { id: input.examId }, include: { versions: { orderBy: { version: "desc" }, take: 1, include: { _count: { select: { questions: true } } } } } });
          const version = exam?.versions[0];
          if (!exam || !version) return res.json(rpcError(id, -32004, "Exam draft not found."));
          if (exam.status === "ARCHIVED") return res.json(rpcError(id, -32002, "Archived exam cannot be published."));
          if (version._count.questions === 0) return res.json(rpcError(id, -32002, "Add at least one question before publishing."));
          const publishedAt = version.publishedAt ?? new Date();
          await db.$transaction([
            db.examVersion.update({ where: { id: version.id }, data: { publishedAt } }),
            db.exam.update({ where: { id: exam.id }, data: { status: "PUBLISHED" } }),
          ]);
          output = { examId: exam.id, versionId: version.id, status: "PUBLISHED", publishedAt }; summary = "published exam " + exam.id; break;
        }
        case "inspect_exam_assignments": {
          if (!scope(key, "papers:read")) return res.json(rpcError(id, -32003, "Missing papers:read scope."));
          const input = z.object({ examId: z.string().min(1), studentId: z.number().int().positive().optional() }).parse(args);
          const exam = await db.exam.findUnique({
            where: { id: input.examId },
            select: {
              id: true, title: true, status: true,
              versions: {
                where: { publishedAt: { not: null } },
                orderBy: { version: "desc" },
                select: {
                  id: true, version: true, publishedAt: true,
                  assignments: {
                    ...(input.studentId ? { where: { studentId: input.studentId } } : {}),
                    orderBy: { assignedAt: "desc" },
                    include: {
                      student: { select: { id: true, fullName: true, email: true, registrationNumber: true, branchName: true, accessStatus: true } },
                      submission: { select: { status: true, submittedAt: true, score: true, maximumScore: true } },
                      session: { select: { status: true, startedAt: true, lastHeartbeatAt: true } },
                    },
                  },
                },
              },
            },
          });
          if (!exam) return res.json(rpcError(id, -32004, "Exam not found."));
          output = { exam, assignmentCount: exam.versions.reduce((total, version) => total + version.assignments.length, 0) };
          summary = "inspected assignments for exam " + exam.id; break;
        }
        case "get_admin_system_health": {
          if (!scope(key, "activity:read")) return res.json(rpcError(id, -32003, "Missing activity:read scope."));
          const started = Date.now();
          const [approvedStudents, pendingStudents, rejectedStudents, approvedQuestions, draftQuestions, rejectedQuestions, deletedQuestions, exams, assignments, activeSessions, submissions] = await Promise.all([
            db.user.count({ where: { role: "STUDENT", accessStatus: "APPROVED", NOT: { email: { endsWith: ".deleted.invalid" } } } }),
            db.user.count({ where: { role: "STUDENT", accessStatus: "PENDING", NOT: { email: { endsWith: ".deleted.invalid" } } } }),
            db.user.count({ where: { role: "STUDENT", accessStatus: "REJECTED", NOT: { email: { endsWith: ".deleted.invalid" } } } }),
            db.question.count({ where: { reviewStatus: "APPROVED" } }),
            db.question.count({ where: { reviewStatus: "DRAFT" } }),
            db.question.count({ where: { reviewStatus: "REJECTED" } }),
            db.question.count({ where: { reviewStatus: "DELETED" } }),
            db.exam.count(),
            db.examAssignment.count(),
            db.examSession.count({ where: { status: "ACTIVE" } }),
            db.examSubmission.count(),
          ]);
          output = {
            status: "ok", checkedAt: new Date().toISOString(), databaseQueryMs: Date.now() - started,
            students: { approved: approvedStudents, pending: pendingStudents, rejected: rejectedStudents },
            questions: { approved: approvedQuestions, draft: draftQuestions, rejected: rejectedQuestions, inTrash: deletedQuestions, bankTotal: approvedQuestions + draftQuestions + rejectedQuestions },
            exams: { total: exams }, assignments: { total: assignments },
            sessions: { active: activeSessions }, submissions: { total: submissions },
            note: "Counts only; no emails, answer content, environment variables, tokens, or secrets are returned.",
          };
          summary = "read admin system health counters"; break;
        }
        case "assign_question_paper": {
          if (!scope(key, "exams:assign")) return res.json(rpcError(id, -32003, "Missing exams:assign scope."));
          const input = z.object({ examId: z.string().min(1), studentIds: z.array(z.number().int().positive()).min(1).max(1000), availableFrom: z.string().datetime().optional(), dueAt: z.string().datetime().optional(), confirm: z.literal(true) }).refine(v => new Set(v.studentIds).size === v.studentIds.length, { message: "Student IDs must be unique." }).refine(v => !v.availableFrom || !v.dueAt || new Date(v.dueAt) > new Date(v.availableFrom), { message: "Due date must be after availability date." }).parse(args);
          const exam = await db.exam.findUnique({ where: { id: input.examId }, include: { versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1 } } });
          const version = exam?.versions[0];
          if (!exam || !version) return res.json(rpcError(id, -32004, "No published exam version is available to assign."));
          if (exam.status === "ARCHIVED") return res.json(rpcError(id, -32002, "Archived exams cannot receive assignments."));
          const students = await db.user.findMany({ where: { id: { in: input.studentIds }, role: "STUDENT", accessStatus: "APPROVED" }, select: { id: true } });
          if (students.length !== input.studentIds.length) return res.json(rpcError(id, -32002, "One or more student IDs are not approved students."));
          const assigned = await db.$transaction(async tx => {
            const results: { assignmentId: string; studentId: number }[] = [];
            const alreadyAssignedStudentIds: number[] = [];
            let skipped = 0;
            for (const studentId of input.studentIds) {
              const existing = await tx.examAssignment.findUnique({ where: { examVersionId_studentId: { examVersionId: version.id, studentId } }, select: { id: true } });
              if (existing) { skipped += 1; alreadyAssignedStudentIds.push(studentId); continue; }
              const assignment = await tx.examAssignment.create({ data: {
                examVersionId: version.id, studentId, assignedById: key.userId,
                availableFrom: input.availableFrom ? new Date(input.availableFrom) : null,
                dueAt: input.dueAt ? new Date(input.dueAt) : null,
              }, select: { id: true, studentId: true } });
              const prefs = await tx.studentNotificationPreference.findUnique({ where: { userId: studentId }, select: { examAssignments: true } });
              if (prefs?.examAssignments !== false) {
                await tx.studentNotification.create({ data: {
                  userId: studentId, kind: "EXAM_ASSIGNMENT", title: "New exam assigned",
                  message: exam.title + " has been assigned to you. Open your assigned exams for details.",
                  href: "/assignments", dedupeKey: "exam-assignment:" + assignment.id,
                } });
              }
              results.push({ assignmentId: assignment.id, studentId });
            }
            return { results, skipped, alreadyAssignedStudentIds };
          });
          output = { created: assigned.results.length, skippedExisting: assigned.skipped, alreadyAssignedStudentIds: assigned.alreadyAssignedStudentIds, assignments: assigned.results }; summary = "assigned exam to " + assigned.results.length + " students"; break;
        }
        case "list_exam_results": {
          if(!scope(key,"papers:read"))return res.json(rpcError(id,-32003,"Missing papers:read scope."));
          const input=z.object({limit:z.number().int().min(1).max(100).default(50)}).parse(args);
          const rows=await db.examSubmission.findMany({take:input.limit,orderBy:{receivedAt:"desc"},include:{assignment:{include:{student:{select:{id:true}},examVersion:{include:{exam:{select:{id:true,title:true}}}}}}}});
          output={results:rows.map(x=>({submissionId:x.id,status:x.status,score:x.score,maximumScore:x.maximumScore,submittedAt:x.submittedAt,studentRef:"student-"+x.assignment.student.id,exam:x.assignment.examVersion.exam.title}))};summary="read "+rows.length+" exam results";break;
        }
        case "create_announcement": {
          if(!scope(key,"announcements:write"))return res.json(rpcError(id,-32003,"Missing announcements:write scope."));
          const input=z.object({title:z.string().trim().min(2).max(160),message:z.string().trim().min(1).max(5000),expiresAt:z.string().datetime().optional()}).parse(args);
          const announcement=await db.announcement.create({data:{title:input.title,message:input.message,createdById:key.userId,...(input.expiresAt?{expiresAt:new Date(input.expiresAt)}:{})},select:{id:true,title:true,startsAt:true,expiresAt:true}});
          output={announcement};summary="created announcement";break;
        }
        case "read_mcp_audit": {
          if(!scope(key,"activity:read"))return res.json(rpcError(id,-32003,"Missing activity:read scope."));
          const input=z.object({limit:z.number().int().min(1).max(100).default(50)}).parse(args);
          output={logs:await db.adminMcpAuditLog.findMany({take:input.limit,orderBy:{createdAt:"desc"},select:{id:true,actorId:true,tool:true,success:true,summary:true,createdAt:true}})};summary="read audit log";break;
        }
        case "read_model_drift": {
          if (!scope(key, "models:monitoring:read")) return res.json(rpcError(id, -32003, "Missing models:monitoring:read scope."));
          const input = z.object({ modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/).optional(), limit: z.number().int().min(1).max(500).default(100) }).parse(args);
          const rows = await db.modelDriftBucket.findMany({
            where: input.modelId ? { modelId: input.modelId } : {},
            take: input.limit,
            orderBy: [{ periodStart: "desc" }, { featureName: "asc" }],
            select: { modelId: true, version: true, featureName: true, bucket: true, periodStart: true, count: true },
          });
          output = { buckets: rows, note: "Aggregated feature counts only; no raw inputs or predictions are retained." };
          summary = "read " + rows.length + " model monitoring buckets"; break;
        }
        case "queue_model_retraining": {
          if (!scope(key, "models:train")) return res.json(rpcError(id, -32003, "Missing models:train scope."));
          const input = z.object({
            modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/),
            seed: z.number().int().min(0).max(1000000).default(42),
            epochs: z.number().int().min(1).max(200).default(80),
            batchSize: z.number().int().min(1).max(512).default(32),
            confirm: z.literal(true),
          }).parse(args);
          const active = await db.registeredModel.findFirst({
            where: { modelId: input.modelId, isActive: true },
            orderBy: { version: "desc" },
            select: { version: true, trainingDatasetId: true },
          });
          if (!active?.trainingDatasetId) return res.json(rpcError(id, -32004, "The active model has no linked training dataset; create a reviewed training dataset and queue training explicitly."));
          const dataset = await db.modelDataset.findUnique({ where: { id: active.trainingDatasetId }, select: { id: true, datasetKind: true } });
          if (!dataset || !["training", "synthetic"].includes(dataset.datasetKind)) return res.json(rpcError(id, -32002, "Retraining requires the active model's original training or synthetic dataset. Verification data is never used."));
          const job = await db.modelTrainingJob.create({
            data: { id: modelAuditId(), datasetId: dataset.id, createdById: key.userId, modelId: input.modelId, seed: input.seed, epochs: input.epochs, batchSize: input.batchSize },
            select: { id: true, modelId: true, datasetId: true, status: true, createdAt: true },
          });
          output = { job, previousActiveVersion: active.version, note: "The worker will create an inactive candidate. Evaluate and explicitly activate it before student inference." };
          summary = "queued retraining for " + input.modelId; break;
        }
        case "list_registered_models": {
          if (!scope(key, "models:read")) return res.json(rpcError(id, -32003, "Missing models:read scope."));
          const input = z.object({ modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/).optional(), limit: z.number().int().min(1).max(100).default(50) }).parse(args);
          const rows = await db.registeredModel.findMany({ where: input.modelId ? { modelId: input.modelId } : {}, take: input.limit, orderBy: [{ modelId: "asc" }, { version: "desc" }] });
          output = { models: rows.map(row => ({ id: row.id, modelId: row.modelId, version: row.version, algorithm: row.algorithm, task: row.task, dataset: row.dataset, trainingDatasetId: row.trainingDatasetId, artifact: safeArtifactJson(row.artifactJson), active: row.isActive, createdAt: row.createdAt, activatedAt: row.activatedAt })) };
          summary = "listed " + rows.length + " model versions"; break;
        }
        case "create_model_dataset": {
          if (!scope(key, "models:dataset:create")) return res.json(rpcError(id, -32003, "Missing models:dataset:create scope."));
          const valueSchema = z.union([z.string().max(5000), z.number().finite(), z.boolean()]);
          const input = z.object({
            name: z.string().trim().min(2).max(100),
            task: z.enum(["classification", "regression"]),
            targetColumn: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
            targetType: z.enum(["string", "number"]),
            featureSchema: z.array(z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), type: z.enum(["string", "number", "boolean"]) })).min(1).max(32),
            samples: z.array(z.record(z.string(), valueSchema)).min(1).max(500),
            sourceDescription: z.string().trim().min(8).max(1000),
            sourceAttested: z.boolean().default(false),
            confirmSourceAttestation: z.boolean().default(false),
            datasetKind: z.enum(["training", "validation", "verification", "synthetic"]),
          }).parse(args);
          if (input.task === "regression" && input.targetType !== "number") return res.json(rpcError(id, -32602, "Regression target must be numeric."));
          if (input.sourceAttested && !input.confirmSourceAttestation) return res.json(rpcError(id, -32002, "Explicitly confirm source attestation before marking a dataset attested."));
          const featureNames = input.featureSchema.map(feature => feature.name);
          if (new Set(featureNames).size !== featureNames.length || featureNames.includes(input.targetColumn)) return res.json(rpcError(id, -32602, "Feature names must be unique and must not contain the target column."));
          const sensitiveColumn = (name: string) => /(?:studentid|userid|email|phone|name|address|ipaddress|password|token|freetext|rawanswer|answertext)/.test(name.toLowerCase().replace(/[^a-z0-9]/g, ""));
          if ([...featureNames, input.targetColumn].some(sensitiveColumn)) return res.json(rpcError(id, -32602, "Dataset columns must not contain direct student identifiers or raw personal/free-text fields; use de-identified aggregate features."));
          const expectedKeys = [...featureNames, input.targetColumn].sort();
          for (let index = 0; index < input.samples.length; index++) {
            const row = input.samples[index];
            if (JSON.stringify(Object.keys(row).sort()) !== JSON.stringify(expectedKeys)) return res.json(rpcError(id, -32602, "Every row must contain exactly the declared feature columns and target."));
            for (const feature of input.featureSchema) {
              const value = row[feature.name];
              if (typeof value !== feature.type || (typeof value === "number" && !Number.isFinite(value))) return res.json(rpcError(id, -32602, "Row " + index + " has an invalid value for feature " + feature.name + "."));
            }
            const target = row[input.targetColumn];
            if (typeof target !== input.targetType || (typeof target === "number" && !Number.isFinite(target))) return res.json(rpcError(id, -32602, "Row " + index + " has an invalid target value."));
          }
          const samplesJson = stableJson(input.samples);
          if (Buffer.byteLength(samplesJson, "utf8") > 1_500_000) return res.json(rpcError(id, -32602, "Dataset payload exceeds the 1.5 MB limit."));
          const schemaJson = stableJson({ features: input.featureSchema, targetColumn: input.targetColumn, targetType: input.targetType });
          const fingerprint = sha(stableJson({ task: input.task, schema: JSON.parse(schemaJson), samples: JSON.parse(samplesJson) }));
          const dataset = await db.modelDataset.create({ data: { id: modelAuditId(), createdById: key.userId, name: input.name, task: input.task, targetColumn: input.targetColumn, featureSchemaJson: schemaJson, samplesJson, rowCount: input.samples.length, sourceDescription: input.sourceDescription, sourceAttested: input.sourceAttested, datasetKind: input.datasetKind, fingerprint }, select: { id: true, name: true, task: true, targetColumn: true, rowCount: true, sourceAttested: true, datasetKind: true, fingerprint: true, createdAt: true } });
          output = { dataset }; summary = "created " + input.datasetKind + " dataset with " + input.samples.length + " rows"; break;
        }
        case "get_model_verification_data": {
          if (!scope(key, "models:verification:read")) return res.json(rpcError(id, -32003, "Missing models:verification:read scope."));
          const input = z.object({ datasetId: z.string().min(1), offset: z.number().int().min(0).max(10000).default(0), limit: z.number().int().min(1).max(100).default(50) }).parse(args);
          const dataset = await db.modelDataset.findUnique({ where: { id: input.datasetId } });
          if (!dataset || dataset.datasetKind !== "verification" || !dataset.sourceAttested) return res.json(rpcError(id, -32004, "An attested verification dataset was not found."));
          const samples = JSON.parse(dataset.samplesJson) as unknown[];
          output = { dataset: { id: dataset.id, name: dataset.name, task: dataset.task, targetColumn: dataset.targetColumn, featureSchema: JSON.parse(dataset.featureSchemaJson), rowCount: dataset.rowCount, fingerprint: dataset.fingerprint }, offset: input.offset, rows: samples.slice(input.offset, input.offset + input.limit), hasMore: input.offset + input.limit < samples.length };
          summary = "read verification dataset page " + input.offset; break;
        }
        case "queue_model_training": {
          if (!scope(key, "models:train")) return res.json(rpcError(id, -32003, "Missing models:train scope."));
          const input = z.object({ datasetId: z.string().min(1), modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/), seed: z.number().int().min(0).max(1000000).default(42), epochs: z.number().int().min(1).max(200).default(80), batchSize: z.number().int().min(1).max(512).default(32), confirm: z.literal(true) }).parse(args);
          const dataset = await db.modelDataset.findUnique({ where: { id: input.datasetId } });
          if (!dataset || !["training", "synthetic"].includes(dataset.datasetKind)) return res.json(rpcError(id, -32002, "Training requires a training or synthetic dataset; verification data cannot be used for training."));
          const job = await db.modelTrainingJob.create({ data: { id: modelAuditId(), datasetId: dataset.id, createdById: key.userId, modelId: input.modelId, seed: input.seed, epochs: input.epochs, batchSize: input.batchSize, status: "QUEUED", progress: 0 }, select: { id: true, datasetId: true, modelId: true, status: true, progress: true, seed: true, epochs: true, batchSize: true, createdAt: true } });
          output = { job, note: "Job queued. A configured training worker must claim it before training starts." }; summary = "queued model training job " + job.id; break;
        }
        case "list_model_training_jobs": {
          if (!scope(key, "models:read")) return res.json(rpcError(id, -32003, "Missing models:read scope."));
          const input = z.object({ limit: z.number().int().min(1).max(100).default(50) }).parse(args);
          const jobs = await db.modelTrainingJob.findMany({ where: { createdById: key.userId }, take: input.limit, orderBy: { createdAt: "desc" }, select: { id: true, datasetId: true, modelId: true, status: true, progress: true, errorMessage: true, workerId: true, leaseExpiresAt: true, resultJson: true, createdAt: true, startedAt: true, completedAt: true, updatedAt: true } });
          output = { jobs: jobs.map(job => ({ ...job, result: safeArtifactJson(job.resultJson), resultJson: undefined })) }; summary = "listed " + jobs.length + " training jobs"; break;
        }
        case "register_model_version": {
          if (!scope(key, "models:register")) return res.json(rpcError(id, -32003, "Missing models:register scope."));
          const input = z.object({ modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/), version: z.number().int().min(1), algorithm: z.enum(["random_forest","gradient_boosting","logistic_regression","linear_regression","xgboost","pytorch","custom"]), task: z.enum(["classification","regression"]), datasetId: z.string().min(1), artifactUri: z.string().regex(/^(https:\/\/[^\s]+|r2:\/\/[A-Za-z0-9._/-]+)$/), sha256: z.string().regex(/^[a-fA-F0-9]{64}$/), framework: z.string().max(80).default("unknown"), inputSchema: z.record(z.string(), z.unknown()).default({}), outputSchema: z.record(z.string(), z.unknown()).default({}), confirm: z.literal(true) }).parse(args);
          const dataset = await db.modelDataset.findUnique({ where: { id: input.datasetId } });
          if (!dataset || dataset.task !== input.task || !["training","synthetic"].includes(dataset.datasetKind)) return res.json(rpcError(id, -32002, "Model task must match a training/synthetic dataset."));
          const artifact = { uri: input.artifactUri, sha256: input.sha256.toLowerCase(), framework: input.framework, inputSchema: input.inputSchema, outputSchema: input.outputSchema };
          const model = await db.registeredModel.create({ data: { id: modelAuditId(), modelId: input.modelId, version: input.version, algorithm: input.algorithm, task: input.task, dataset: dataset.name, trainingDatasetId: dataset.id, artifactJson: stableJson(artifact), isActive: false }, select: { id: true, modelId: true, version: true, algorithm: true, task: true, dataset: true, trainingDatasetId: true, createdAt: true } });
          await db.modelRegistryAudit.create({ data: { id: modelAuditId(), actorId: key.userId, modelId: model.modelId, version: model.version, action: "REGISTERED", details: stableJson({ datasetId: dataset.id, sha256: artifact.sha256 }) } });
          output = { model, status: "CANDIDATE_NOT_ACTIVE" }; summary = "registered candidate model version " + model.modelId + "@" + model.version; break;
        }
        case "record_model_evaluation": {
          if (!scope(key, "models:evaluate")) return res.json(rpcError(id, -32003, "Missing models:evaluate scope."));
          const metricsSchema = z.object({ accuracy: z.number().min(0).max(1).optional(), baselineAccuracy: z.number().min(0).max(1).optional(), mae: z.number().min(0).max(1e9).optional(), baselineMae: z.number().min(0).max(1e9).optional(), precision: z.number().min(0).max(1).optional(), recall: z.number().min(0).max(1).optional(), f1: z.number().min(0).max(1).optional(), rmse: z.number().min(0).max(1e9).optional() });
          const input = z.object({ modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/), candidateVersion: z.number().int().min(1), baselineVersion: z.number().int().min(1), datasetId: z.string().min(1), sampleCount: z.number().int().min(1), metrics: metricsSchema, confirm: z.literal(true) }).parse(args);
          if (input.candidateVersion === input.baselineVersion) return res.json(rpcError(id, -32602, "Candidate and baseline versions must differ."));
          const [candidate, baseline, dataset] = await Promise.all([
            db.registeredModel.findUnique({ where: { modelId_version: { modelId: input.modelId, version: input.candidateVersion } } }),
            db.registeredModel.findUnique({ where: { modelId_version: { modelId: input.modelId, version: input.baselineVersion } } }),
            db.modelDataset.findUnique({ where: { id: input.datasetId } }),
          ]);
          if (!candidate || !baseline || !dataset || dataset.datasetKind !== "verification" || !dataset.sourceAttested || candidate.task !== baseline.task || candidate.task !== dataset.task) return res.json(rpcError(id, -32002, "Candidate, baseline, and attested verification dataset must exist and have matching tasks."));
          const candidateArtifactMetadata = JSON.parse(candidate.artifactJson) as { modelArtifact?: unknown };
          if (candidateArtifactMetadata.modelArtifact) return res.json(rpcError(id, -32002, "Native model artifacts must use evaluate_registered_model so metrics are computed from predictions."));
          if (input.sampleCount !== dataset.rowCount) return res.json(rpcError(id, -32602, "Evaluation sampleCount must equal the verification dataset row count."));
          const metrics = input.metrics;
          let passed = false;
          if (candidate.task === "classification") {
            if (metrics.accuracy === undefined || metrics.baselineAccuracy === undefined) return res.json(rpcError(id, -32602, "Classification evaluation requires accuracy and baselineAccuracy."));
            passed = metrics.accuracy >= metrics.baselineAccuracy;
          } else {
            if (metrics.mae === undefined || metrics.baselineMae === undefined) return res.json(rpcError(id, -32602, "Regression evaluation requires mae and baselineMae."));
            passed = metrics.mae <= metrics.baselineMae;
          }
          const evaluation = await db.modelEvaluation.create({ data: { id: modelAuditId(), actorId: key.userId, modelId: input.modelId, candidateVersion: input.candidateVersion, baselineVersion: input.baselineVersion, datasetId: dataset.id, evaluationDataset: dataset.name, datasetFingerprint: dataset.fingerprint, sampleCount: input.sampleCount, metricsJson: stableJson(metrics), status: passed ? "PASSED" : "FAILED" }, select: { id: true, modelId: true, candidateVersion: true, baselineVersion: true, datasetId: true, sampleCount: true, status: true, evaluatedAt: true } });
          await db.modelRegistryAudit.create({ data: { id: modelAuditId(), actorId: key.userId, modelId: input.modelId, version: input.candidateVersion, action: "EVALUATED", details: stableJson({ evaluationId: evaluation.id, datasetId: dataset.id, status: evaluation.status }) } });
          output = { evaluation, primaryMetric: candidate.task === "classification" ? "accuracy" : "mae", note: "Metrics are admin-attested; this MCP tool records them but does not run model inference." }; summary = "recorded model evaluation " + evaluation.status; break;
        }
        case "evaluate_registered_model": {
          if (!scope(key, "models:evaluate")) return res.json(rpcError(id, -32003, "Missing models:evaluate scope."));
          const input = z.object({
            modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/),
            candidateVersion: z.number().int().min(1),
            baselineVersion: z.number().int().min(1),
            datasetId: z.string().min(1),
            confirm: z.literal(true),
          }).parse(args);
          if (input.candidateVersion === input.baselineVersion) return res.json(rpcError(id, -32602, "Candidate and baseline versions must differ."));
          const [candidate, baseline, dataset] = await Promise.all([
            db.registeredModel.findUnique({ where: { modelId_version: { modelId: input.modelId, version: input.candidateVersion } } }),
            db.registeredModel.findUnique({ where: { modelId_version: { modelId: input.modelId, version: input.baselineVersion } } }),
            db.modelDataset.findUnique({ where: { id: input.datasetId } }),
          ]);
          if (!candidate || !baseline || !dataset) return res.json(rpcError(id, -32004, "Candidate, baseline, or verification dataset was not found."));
          if (dataset.datasetKind !== "verification" || !dataset.sourceAttested || candidate.task !== baseline.task || candidate.task !== dataset.task) {
            return res.json(rpcError(id, -32002, "Candidate, baseline, and attested verification dataset must have matching tasks."));
          }
          const candidateMetadata = JSON.parse(candidate.artifactJson) as { sha256?: unknown; modelArtifact?: unknown };
          const baselineMetadata = JSON.parse(baseline.artifactJson) as { sha256?: unknown; modelArtifact?: unknown };
          if (typeof candidateMetadata.sha256 !== "string" || !candidateMetadata.modelArtifact ||
              sha(stableJson(candidateMetadata.modelArtifact)) !== candidateMetadata.sha256 ||
              typeof baselineMetadata.sha256 !== "string" || !baselineMetadata.modelArtifact ||
              sha(stableJson(baselineMetadata.modelArtifact)) !== baselineMetadata.sha256) {
            return res.json(rpcError(id, -32002, "Automated evaluation requires checksum-valid native model artifacts."));
          }
          const rows = JSON.parse(dataset.samplesJson) as Record<string, unknown>[];
          if (rows.length !== dataset.rowCount) return res.json(rpcError(id, -32602, "Verification dataset row count does not match its stored metadata."));
          const metrics = evaluateModelArtifacts(candidateMetadata.modelArtifact, baselineMetadata.modelArtifact, rows, dataset.targetColumn, candidate.task as "classification" | "regression");
          const passed = candidate.task === "classification"
            ? metrics.accuracy >= metrics.baselineAccuracy
            : metrics.mae <= metrics.baselineMae;
          const evaluation = await db.modelEvaluation.create({
            data: {
              id: modelAuditId(),
              actorId: key.userId,
              modelId: input.modelId,
              candidateVersion: input.candidateVersion,
              baselineVersion: input.baselineVersion,
              datasetId: dataset.id,
              evaluationDataset: dataset.name,
              datasetFingerprint: dataset.fingerprint,
              sampleCount: dataset.rowCount,
              metricsJson: stableJson(metrics),
              status: passed ? "PASSED" : "FAILED",
            },
            select: { id: true, modelId: true, candidateVersion: true, baselineVersion: true, datasetId: true, sampleCount: true, status: true, evaluatedAt: true },
          });
          await db.modelRegistryAudit.create({
            data: {
              id: modelAuditId(),
              actorId: key.userId,
              modelId: input.modelId,
              version: input.candidateVersion,
              action: "EVALUATED",
              details: stableJson({ evaluationId: evaluation.id, datasetId: dataset.id, status: evaluation.status, metrics }),
            },
          });
          output = { evaluation, metrics, primaryMetric: candidate.task === "classification" ? "accuracy" : "mae", note: "Metrics were computed from candidate and baseline predictions on the attested verification dataset." };
          summary = "computed model evaluation " + evaluation.status;
          break;
        }
        case "activate_model_version": {
          if (!scope(key, "models:activate")) return res.json(rpcError(id, -32003, "Missing models:activate scope."));
          const input = z.object({ modelId: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/), version: z.number().int().min(1), confirm: z.literal(true) }).parse(args);
          const candidate = await db.registeredModel.findUnique({ where: { modelId_version: { modelId: input.modelId, version: input.version } } });
          if (!candidate) return res.json(rpcError(id, -32004, "Registered model version not found."));
          const passing = await db.modelEvaluation.findFirst({ where: { modelId: input.modelId, candidateVersion: input.version, status: "PASSED" }, orderBy: { evaluatedAt: "desc" } });
          const verifiedDataset = passing ? await db.modelDataset.findUnique({ where: { id: passing.datasetId } }) : null;
          if (!passing || !verifiedDataset || verifiedDataset.datasetKind !== "verification" || !verifiedDataset.sourceAttested) return res.json(rpcError(id, -32002, "Activation requires a passing evaluation on an attested verification dataset."));
          await db.$transaction(async tx => {
            await tx.registeredModel.updateMany({ where: { modelId: input.modelId, isActive: true }, data: { isActive: false } });
            await tx.registeredModel.update({ where: { id: candidate.id }, data: { isActive: true, activatedAt: new Date() } });
            await tx.modelRegistryAudit.create({ data: { id: modelAuditId(), actorId: key.userId, modelId: input.modelId, version: input.version, action: "ACTIVATED", details: stableJson({ evaluationId: passing.id, verificationDatasetId: verifiedDataset.id }) } });
          });
          output = { modelId: input.modelId, activeVersion: input.version, assignment: "active registry version", note: "This sets the active registry version. Feature inference must be wired to read this registry before student-facing behavior changes." }; summary = "activated model " + input.modelId + " version " + input.version; break;
        }
        default:return res.json(rpcError(id,-32602,"Unknown tool."));
      }
      success=true;
      return res.json(rpcResult(id,output));
    } catch(error) {
      if (!(error instanceof z.ZodError)) {
        const diagnostic = error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) };
        console.error("[admin-mcp] tool execution failed", { tool: String(params.name).slice(0, 80), ...diagnostic });
      }
      const message=error instanceof z.ZodError?error.issues.map(issue=>issue.message).join("; "):"Tool request failed.";
      return res.json({jsonrpc:"2.0",id,result:{content:[{type:"text",text:message}],isError:true}});
    } finally {
      await db.adminMcpAuditLog.create({data:{actorId:key.userId,tool:String(params.name).slice(0,80),success,summary:summary.slice(0,300)}}).catch(()=>undefined);
    }
  });
  return router;
}
