/**
 * npm run eval:extract [-- --update-baseline] [-- --only <file-substring>]
 *
 * Runs the real classify + extract pipeline (no database) on every document in evals/documents
 * that has an answer in evals/expected, prints field-level accuracy, and exits 1 if field or
 * classification accuracy drops below evals/baseline.json. CI runs it when src/lib/ai changes
 * (.github/workflows/eval.yml). Spends real API money: about $1-3 for 30-40 documents.
 *
 * Needs ANTHROPIC_API_KEY, CLAUDE_MODEL_HAIKU and CLAUDE_MODEL_SONNET. Started with
 * --conditions=react-server so the server-only modules load outside Next.js.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { aiModels } from "@/lib/ai/config";
import { createAiClient } from "@/lib/ai/client";
import { errorCode } from "@/lib/ai/errors";
import { compareToBaseline, pct, scoreDocument, summarize, type Baseline, type DocumentScore, type ExpectedDocument } from "@/lib/ai/eval-score";
import { runPipeline } from "@/lib/ai/pipeline";

const ROOT = process.cwd();
const EVALS = path.join(ROOT, "evals");
const BASELINE = path.join(EVALS, "baseline.json");
const args = process.argv.slice(2);
const update = args.includes("--update-baseline");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("eval:extract needs ANTHROPIC_API_KEY (in CI: the ANTHROPIC_API_KEY Actions secret).");
    process.exit(1);
  }
  const models = aiModels();
  const client = createAiClient();
  const expectedFiles = readdirSync(path.join(EVALS, "expected")).filter((f) => f.endsWith(".json") && (!only || f.includes(only))).sort();
  if (expectedFiles.length === 0) {
    console.error("No expected answers in evals/expected.");
    process.exit(1);
  }

  let cost = 0;
  let unpriced = 0;
  const scores: DocumentScore[] = [];
  for (const file of expectedFiles) {
    const expected = JSON.parse(readFileSync(path.join(EVALS, "expected", file), "utf8")) as ExpectedDocument;
    const bytes = new Uint8Array(readFileSync(path.join(EVALS, "documents", expected.file)));
    try {
      const result = await runPipeline({ bytes, mimeType: expected.mime_type }, {
        client,
        models,
        recordUsage: async (u) => {
          if (u.costUsd === null) unpriced += 1;
          cost += u.costUsd ?? 0;
        },
      });
      scores.push(scoreDocument(expected, result));
    } catch (error) {
      scores.push(scoreDocument(expected, null, errorCode(error)));
    }
    const s = scores.at(-1)!;
    const right = s.fields.filter((f) => f.valueCorrect).length;
    console.log(
      `${expected.file.padEnd(44)} ${String(right).padStart(3)}/${String(s.fields.length).padEnd(3)} fields  ` +
        `${s.classificationCorrect ? "class ok " : "class BAD"}  ${s.flagsCorrect ? "flags ok " : "flags BAD"}${s.error ? `  error ${s.error}` : ""}`,
    );
    for (const f of s.fields.filter((x) => !x.valueCorrect)) console.log(`    wrong: ${f.field}`);
  }

  const summary = summarize(scores);
  console.log("\nPer field (value correct / total):");
  for (const [field, { correct, total }] of Object.entries(summary.byField).sort()) {
    console.log(`  ${field.padEnd(24)} ${String(correct).padStart(3)}/${total}`);
  }
  console.log(
    `\nModels: classify ${models.classify}, extract ${models.extract}\n` +
      `Documents ${summary.documents}, fields ${summary.fields}\n` +
      `Field accuracy          ${pct(summary.fieldAccuracy)}\n` +
      `Page accuracy           ${pct(summary.pageAccuracy)} (of correct values)\n` +
      `Classification accuracy ${pct(summary.classificationAccuracy)}\n` +
      `Instruction flags       ${pct(summary.flagAccuracy)}\n` +
      `Cost                    $${cost.toFixed(4)}${unpriced ? ` (+${unpriced} calls with no price in pricing.ts)` : ""}`,
  );

  mkdirSync(path.join(EVALS, "results"), { recursive: true });
  writeFileSync(path.join(EVALS, "results", "latest.json"), JSON.stringify({ models, summary, scores }, null, 2) + "\n");

  if (only) {
    console.log("\n--only: not compared with the baseline.");
    return;
  }
  if (update) {
    const baseline: Baseline = {
      field_accuracy: summary.fieldAccuracy,
      classification_accuracy: summary.classificationAccuracy,
      documents: summary.documents,
      models,
      saved_at: new Date().toISOString(),
    };
    writeFileSync(BASELINE, JSON.stringify(baseline, null, 2) + "\n");
    console.log("\nSaved evals/baseline.json. Commit it.");
    return;
  }
  const baseline: Baseline = existsSync(BASELINE)
    ? JSON.parse(readFileSync(BASELINE, "utf8"))
    : { field_accuracy: null, classification_accuracy: null, documents: null, models: null, saved_at: null };
  if (baseline.documents !== null && baseline.documents !== summary.documents) {
    console.log(`\nNote: the baseline was saved with ${baseline.documents} documents; this run has ${summary.documents}. Save a new baseline when you change the set.`);
  }
  const problems = compareToBaseline(summary, baseline);
  if (problems.length > 0) {
    console.error(`\nFAIL\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`\nPASS (baseline ${pct(baseline.field_accuracy ?? 0)} field accuracy)`);
}

main().catch((error) => {
  console.error(`eval:extract failed: ${errorCode(error)}`);
  process.exit(1);
});
