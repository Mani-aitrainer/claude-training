#!/usr/bin/env node
/*
 * PostToolUse hook (matcher: Edit|Write).
 * After Claude edits a .js file under js/ or tests/:
 *   1. Syntax check with `node --check` (our "linter": ShopWave has no build step)
 *   2. CLAUDE.md conventions that a regex can catch:
 *      - no .html( with a variable (XSS, Section 4 bug B2)
 *      - no PII keys in ShopLogger calls (Section 4 bug B1)
 *      - no prices read from DOM data attributes (Section 4 bug B3)
 *   3. Optional formatting: set SHOPWAVE_FORMAT=1 to run Prettier (needs npm/network once)
 * Exit 2 = the edit already happened, but stderr goes to Claude as feedback it must act on.
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let input;
  try { input = JSON.parse(raw); } catch { process.exit(0); }
  const file = input.tool_input && input.tool_input.file_path;
  if (!file || !/\.js$/.test(file) || !/(^|[\\/])(js|tests)[\\/]/.test(file)) process.exit(0);
  if (!fs.existsSync(file)) process.exit(0);

  const problems = [];

  // 1. Syntax
  const syntax = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (syntax.status !== 0) problems.push("Syntax error:\n" + (syntax.stderr || "").trim());

  // 2. Conventions (line-based so we can point at file:line)
  const rel = path.relative(process.env.CLAUDE_PROJECT_DIR || process.cwd(), file);
  let inLog = null; // line number where the current log.info|warn|error( call started
  fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (/\.html\(\s*[^)\s"'`]/.test(line))
      problems.push(`${at} uses .html() with a variable. Use $("<tag>").text(value) (CLAUDE.md, XSS).`);
    if (/\blog\.(info|warn|error)\(/.test(line)) inLog = i + 1;
    if (inLog && /\b(email|phone|address|fullName|customerName)\s*:/.test(line))
      problems.push(`${at} logs PII (event starting at line ${inLog}). Remove email/phone/address/name (CLAUDE.md).`);
    if (inLog && /\)\s*;?\s*$/.test(line)) inLog = null;
    if (/data\(\s*["']price["']\s*\)|attr\(\s*["']data-price["']\s*\)/.test(line))
      problems.push(`${at} reads a price from the DOM. Read it from PRODUCTS (CLAUDE.md).`);
  });

  // 3. Optional formatting
  if (process.env.SHOPWAVE_FORMAT === "1" && problems.length === 0) {
    spawnSync("npx", ["--yes", "prettier", "--write", file], { encoding: "utf8", shell: true });
  }

  if (problems.length) {
    process.stderr.write(`lint-js hook found ${problems.length} problem(s) in ${rel}:\n- ${problems.join("\n- ")}\nFix them before continuing.\n`);
    process.exit(2);
  }
  process.exit(0);
});
